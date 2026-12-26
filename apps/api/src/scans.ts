// A phone that scanned the one printed code (decision 63). Until its owner says "34 is mine",
// the phone holds only a random scan id and sees only a number: the order's private token comes
// with the confirmation. Which order it may open is decided in packages/shared/src/scan.ts.
import { and, eq, inArray, isNull, schema, sql, type Database } from "@ordorago/db";
import { parseOrderNumber } from "@ordorago/shared/number-format";
import { offeredOrders, resolveScan } from "@ordorago/shared/scan";
import { branchSettingsSchema } from "@ordorago/shared/schemas";
import { serviceDateFor } from "@ordorago/shared/service-date";
import type { Live } from "./live/index.ts";
import { TICKET, newTicket } from "./order-qr.ts";
import type { ShortLived, Stored } from "./short-lived.ts";

type Branch = typeof schema.branches.$inferSelect;
type Order = typeof schema.orders.$inferSelect;

/** As long as somebody might wait at the counter for their order to be added. */
const SCAN_SECONDS = 30 * 60;

interface Scan {
  branchId: string;
  serviceDate: string;
  /** Its half hour is counted from the scan itself: using it never makes it last longer. */
  startedAt: number;
  /** The phone was inside when it scanned (decision 72). */
  inside?: true;
  /** The order on the phone's screen, not confirmed yet. */
  orderId: string | null;
  /** They said yes and got it: a lost answer is given again, never another order. */
  mine?: true;
  /** The number they typed before the counter added it: opens by itself, and no other. */
  wanted?: string;
  refused: string[];
}

export type ScanView =
  | { state: "order"; number: string }
  | { state: "pick"; numbers: string[] }
  | { state: "early" }
  | { state: "type" };

/** What the phone shows, or the order it follows from now on. */
export type ScanResult = { view: ScanView } | { order: Order };

/**
 * Reserves one order for the phone's address, before it gets it; the answer gives the place
 * back. Null when that address already took as many as it may: they type the number.
 */
export type Reserve = () => Promise<(() => Promise<unknown>) | null>;

export type Scans = ReturnType<typeof createScans>;

/**
 * The customer's yes (or their typed number): counted once per order. Tells staff screens the
 * first time.
 */
export async function confirmOrder(
  db: Database,
  live: Live,
  order: Order,
  news: "created" | "confirmed" = "confirmed",
): Promise<Order> {
  return (await confirmFirst(db, live, order, news)) ?? order;
}

/** The same, for a yes that only one phone may give: null when the order was taken or closed. */
async function confirmFirst(
  db: Database,
  live: Live,
  order: Order,
  news: "created" | "confirmed" = "confirmed",
): Promise<Order | null> {
  if (order.confirmedAt) return null;
  const [saved] = await db
    .update(schema.orders)
    .set({
      confirmedAt: sql`now()`,
      scannedAt: sql`coalesce(${schema.orders.scannedAt}, now())`,
    })
    .where(
      and(
        eq(schema.orders.id, order.id),
        isNull(schema.orders.confirmedAt),
        inArray(schema.orders.status, ["WAITING", "READY"]),
      ),
    )
    .returning();
  if (saved) await live.publishStaff(saved, news);
  return saved ?? null;
}

export function createScans(deps: { db: Database; live: Live; store: ShortLived }) {
  const { db, live, store } = deps;
  const key = (id: string) => `scan:${id}`;

  const secondsLeft = (scan: Scan) =>
    Math.ceil(SCAN_SECONDS - (Date.now() - (scan.startedAt ?? 0)) / 1000);
  const read = async (id: string) => {
    const seen = TICKET.test(id) ? await store.get<Scan>(key(id)) : null;
    return seen && secondsLeft(seen.value) > 0 ? seen : null;
  };
  const save = (id: string, seen: Stored<Scan>, next: Scan) =>
    store.swap(key(id), seen, next, Math.max(1, secondsLeft(next)));

  const orderOf = async (orderId: string) =>
    (await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)))[0];

  const waitingOrders = (scan: Scan) =>
    db
      .select()
      .from(schema.orders)
      .where(
        and(
          eq(schema.orders.branchId, scan.branchId),
          eq(schema.orders.serviceDate, scan.serviceDate),
          eq(schema.orders.status, "WAITING"),
        ),
      );

  /** Marks the order as open on a phone. False when that is no longer true for this scan. */
  async function claim(order: Order): Promise<boolean> {
    const [saved] = await db
      .update(schema.orders)
      .set({ scannedAt: sql`coalesce(${schema.orders.scannedAt}, now())` })
      .where(
        and(
          eq(schema.orders.id, order.id),
          eq(schema.orders.status, "WAITING"),
          isNull(schema.orders.confirmedAt),
          // Two phones at the same moment: only one gets the order that waited for a scan
          ...(order.scannedAt ? [] : [isNull(schema.orders.scannedAt)]),
        ),
      )
      .returning();
    if (saved && !order.scannedAt) await live.publishStaff(saved, "scanned");
    return Boolean(saved);
  }

  /**
   * After "Not my number" the order waits for its scan again, unless another phone still has it
   * open: one phone's no never changes what another one shows.
   */
  async function release(orderId: string) {
    const [saved] = await db
      .update(schema.orders)
      .set({ scannedAt: null })
      .where(
        and(
          eq(schema.orders.id, orderId),
          isNull(schema.orders.confirmedAt),
          sql`not exists (${store.having("scan:", "orderId", orderId)})`,
        ),
      )
      .returning();
    if (saved) await live.publishStaff(saved, "unscanned");
  }

  /** Gives the order to this scan, once: only the first yes gets it. */
  async function take(id: string, order: Order, reserve: Reserve): Promise<ScanResult | null> {
    if (order.confirmedAt) return null;
    const giveBack = await reserve();
    if (!giveBack) return { view: { state: "type" } };
    const won = await confirmFirst(db, live, order);
    if (!won) {
      await giveBack();
      return null;
    }
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const seen = await read(id);
      if (!seen || (await save(id, seen, { ...seen.value, orderId: order.id, mine: true }))) break;
    }
    return { order: won };
  }

  /** What this scan shows now, after `change`. Null when the scan is unknown or too old. */
  async function settle(
    id: string,
    reserve: Reserve,
    change: (scan: Scan) => Scan = (scan) => scan,
  ): Promise<ScanResult | null> {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const seen = await read(id);
      if (!seen) return null;
      const scan = change(seen.value);
      // Its typed number is being opened at this moment
      if (scan.mine && !scan.orderId) return { view: { state: "early" } };
      if (scan.wanted && !scan.mine) {
        const [order] = await db
          .select()
          .from(schema.orders)
          .where(
            and(
              eq(schema.orders.branchId, scan.branchId),
              eq(schema.orders.serviceDate, scan.serviceDate),
              eq(schema.orders.number, scan.wanted),
              inArray(schema.orders.status, ["WAITING", "READY"]),
            ),
          );
        if (!order && scan !== seen.value && !(await save(id, seen, scan))) continue;
        if (!order) return { view: { state: "early" } };
        // Typing it says it is theirs, exactly as when it was there already
        if (!(await save(id, seen, { ...scan, orderId: order.id, mine: true }))) continue;
        return { order: await confirmOrder(db, live, order) };
      }
      if (scan.orderId) {
        const [order] = await db
          .select()
          .from(schema.orders)
          .where(eq(schema.orders.id, scan.orderId));
        if (scan.mine && order) return { order };
        // Ready before they tapped: their phone rings, unless another phone said yes to it
        if (order?.status === "READY") {
          const taken = await take(id, order, reserve);
          if (taken) return taken;
        }
        if (order?.status === "WAITING" && !order.confirmedAt) {
          if (scan !== seen.value && !(await save(id, seen, scan))) continue;
          return { view: { state: "order", number: order.number } };
        }
        // Somebody else's now, or cancelled: look again
      }
      const orders = await waitingOrders(scan);
      const answer = resolveScan(orders, new Set(scan.refused), new Date());
      const found = answer.kind === "open" ? orders.find((o) => o.id === answer.id) : undefined;
      if (found) {
        if (!(await claim(found))) continue;
        if (!(await save(id, seen, { ...scan, orderId: found.id }))) continue;
        return { view: { state: "order", number: found.number } };
      }
      if (
        (scan !== seen.value || scan.orderId) &&
        !(await save(id, seen, { ...scan, orderId: null }))
      ) {
        continue;
      }
      return {
        view:
          answer.kind === "pick"
            ? { state: "pick", numbers: answer.numbers }
            : { state: answer.kind === "type" ? "type" : "early" },
      };
    }
    throw new Error("the scan kept changing");
  }

  return {
    look: (id: string, reserve: Reserve) => settle(id, reserve),

    async start(
      branch: Branch,
      reserve: Reserve,
      inside = false,
    ): Promise<{ scan: string; result: ScanResult }> {
      const id = newTicket();
      const record: Scan = {
        branchId: branch.id,
        serviceDate: serviceDateFor(branch.timezone, new Date()),
        startedAt: Date.now(),
        ...(inside ? { inside: true } : {}),
        orderId: null,
        refused: [],
      };
      await store.swap(key(id), null, record, SCAN_SECONDS);
      return { scan: id, result: (await settle(id, reserve)) as ScanResult };
    },

    /**
     * A number is typed into this scan: its counter. "over" when it is too old, "done" when it
     * has its order already: one scan never opens a second one.
     */
    async typing(id: string): Promise<{ branch: Branch; inside: boolean } | "over" | "done"> {
      const scan = (await read(id))?.value;
      if (!scan) return "over";
      if (scan.mine) return "done";
      const [branch] = await db
        .select()
        .from(schema.branches)
        .where(eq(schema.branches.id, scan.branchId));
      // Yesterday's scan would open an order it can't see
      if (!branch || serviceDateFor(branch.timezone, new Date()) !== scan.serviceDate)
        return "over";
      return { branch, inside: scan.inside === true };
    },

    /**
     * Opens a new order for this scan. The scan is taken first, so many numbers sent at the
     * same moment open one order; a failure gives it back.
     */
    async open(id: string, make: () => Promise<Order>, reserve: Reserve) {
      const change = async (next: (scan: Scan) => Scan | null) => {
        for (let attempt = 0; attempt < 8; attempt += 1) {
          const seen = await read(id);
          const scan = seen && next(seen.value);
          if (!seen || !scan) return false;
          if (await save(id, seen, scan)) return true;
        }
        return false;
      };
      if (!(await change((s) => (s.mine ? null : { ...s, orderId: null, mine: true })))) {
        return settle(id, reserve);
      }
      try {
        const order = await make();
        await change((s) => ({ ...s, orderId: order.id }));
        return { order };
      } catch (error) {
        await change(({ mine: _taken, ...s }) => s);
        throw error;
      }
    },

    /** They typed this number: its order, now or when the counter adds it. */
    want: (id: string, number: string, reserve: Reserve) =>
      settle(id, reserve, (scan) =>
        scan.mine ? scan : { ...scan, orderId: null, wanted: number },
      ),

    /** "Not my number", about the number on the phone: it may have changed meanwhile. */
    async refuse(id: string, number: string, reserve: Reserve) {
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const seen = await read(id);
        const orderId = seen?.value.orderId;
        if (!seen || !orderId || seen.value.mine) return settle(id, reserve);
        if ((await orderOf(orderId))?.number !== number) return settle(id, reserve);
        const refused = [...seen.value.refused, orderId];
        if (!(await save(id, seen, { ...seen.value, orderId: null, refused }))) continue;
        await release(orderId);
        return settle(id, reserve);
      }
      throw new Error("the scan kept changing");
    },

    /** A number offered to this phone. Anything else changes nothing. */
    async pick(id: string, typed: string, reserve: Reserve) {
      const scan = (await read(id))?.value;
      if (!scan) return null;
      // They have their order; one scan never opens a second one
      if (scan.mine) return settle(id, reserve);
      const [branch] = await db
        .select()
        .from(schema.branches)
        .where(eq(schema.branches.id, scan.branchId));
      const format = branchSettingsSchema.parse(branch?.settings ?? {}).numberFormat;
      const parsed = parseOrderNumber(typed, format);
      const orders = await waitingOrders(scan);
      // Offered a moment ago is enough: the list on the phone may be some seconds old
      const order = offeredOrders(orders, new Set(scan.refused), new Date()).find(
        (o) => parsed.ok && o.number === parsed.number,
      );
      if (!order || !(await claim(order))) return settle(id, reserve);
      return settle(id, reserve, (now) => (now.mine ? now : { ...now, orderId: order.id }));
    },

    /**
     * "Yes, 34 is mine": the order to follow, or what to show when it is gone meanwhile. Only
     * ever about the number they read: a yes to 34 never opens 35.
     */
    async confirm(id: string, number: string, reserve: Reserve): Promise<ScanResult | null> {
      const scan = (await read(id))?.value;
      const order = scan?.orderId && !scan.mine ? await orderOf(scan.orderId) : undefined;
      const taken = order?.number === number ? await take(id, order, reserve) : null;
      return taken ?? settle(id, reserve);
    },
  };
}
