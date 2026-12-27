// A phone that scanned the one printed code (decision 63). Until its owner says "34 is mine",
// the phone holds only a random scan id and sees only a number: the order's private token comes
// with the confirmation. The web page asks for the direct way (decision 86): the one order that
// waits for its scan is theirs at once, and "Not my number" gives it back. Which order it may open is decided in packages/shared/src/scan.ts.
import {
  and,
  eq,
  generatePublicToken,
  inArray,
  isNotNull,
  isNull,
  schema,
  sql,
  type Database,
} from "@ordorago/db";
import { parseOrderNumber } from "@ordorago/shared/number-format";
import { offeredOrders, resolveScan } from "@ordorago/shared/scan";
import { branchSettingsSchema } from "@ordorago/shared/schemas";
import { serviceDateFor } from "@ordorago/shared/service-date";
import type { Live } from "./live/index.ts";
import { TICKET, newTicket } from "./order-qr.ts";
import type { ShortLived, Stored, Writer } from "./short-lived.ts";

type Branch = typeof schema.branches.$inferSelect;
type Order = typeof schema.orders.$inferSelect;

/** As long as somebody might wait at the counter for their order to be added. */
const SCAN_SECONDS = 30 * 60;
/** Another phone that scanned this short ago and has no order yet may be the one it is for. */
const WAITING_PHONE_SECONDS = 2 * 60;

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
  /** The page opens an order without a question when there is no doubt (decision 86). */
  direct?: true;
  /** It got its order that way: "Not my number" still gives it back. */
  auto?: true;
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
export type ScanResult = { view: ScanView } | { order: Order; auto?: boolean };

/**
 * Reserves one order for the phone's address, before it gets it; the answer gives the place
 * back. Null when that address already took as many as it may: they type the number.
 */
export type Reserve = () => Promise<(() => Promise<unknown>) | null>;

export type Scans = ReturnType<typeof createScans>;

/**
 * The customer's yes (or their typed number): counted once per order. Tells staff screens the
 * first time. When a phone had it already, `scannedAt` moves on: now somebody else says it is
 * theirs too, and the first phone can't give it back any more (see `giveBackOrder`). Use the
 * order it returns: its token may be a new one.
 */
export async function confirmOrder(
  db: Database,
  live: Live,
  order: Order,
  news: "created" | "confirmed" = "confirmed",
): Promise<Order> {
  // Twice: the first phone may give it back between the two writes
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const first = await confirmFirst(db, order);
    if (first) {
      await live.publishStaff(first, news);
      return first;
    }
    const [shared] = await db
      .update(schema.orders)
      .set({ scannedAt: sql`clock_timestamp()` })
      .where(
        and(
          eq(schema.orders.id, order.id),
          isNotNull(schema.orders.confirmedAt),
          inArray(schema.orders.status, ["WAITING", "READY"]),
        ),
      )
      .returning();
    if (shared) return shared;
  }
  // Closed meanwhile
  const [now] = await db.select().from(schema.orders).where(eq(schema.orders.id, order.id));
  return now ?? order;
}

/**
 * The same, for a yes that only one phone may give: null when the order was taken or closed.
 * `direct`: opened without a question, so it can be given back while `scannedAt` stays the same
 * as `confirmedAt`. "unopened": only while it still waits for its first scan.
 */
async function confirmFirst(
  db: Writer,
  order: Order,
  direct: false | "unopened" | "picked" = false,
): Promise<Order | null> {
  const [saved] = await db
    .update(schema.orders)
    .set({
      confirmedAt: sql`now()`,
      scannedAt: direct ? sql`now()` : sql`coalesce(${schema.orders.scannedAt}, now())`,
    })
    .where(
      and(
        eq(schema.orders.id, order.id),
        isNull(schema.orders.confirmedAt),
        inArray(schema.orders.status, ["WAITING", "READY"]),
        ...(direct === "unopened"
          ? [isNull(schema.orders.scannedAt), isNull(schema.orders.skippedAt)]
          : []),
      ),
    )
    .returning();
  return saved ?? null;
}

/** The scan was written by another request: undo the order and look again. */
class ScanChanged extends Error {}

export function createScans(deps: { db: Database; live: Live; store: ShortLived }) {
  const { db, live, store } = deps;
  const key = (id: string) => `scan:${id}`;

  const secondsLeft = (scan: Scan) =>
    Math.ceil(SCAN_SECONDS - (Date.now() - (scan.startedAt ?? 0)) / 1000);
  const read = async (id: string) => {
    const seen = TICKET.test(id) ? await store.get<Scan>(key(id)) : null;
    return seen && secondsLeft(seen.value) > 0 ? seen : null;
  };
  const save = (id: string, seen: Stored<Scan>, next: Scan, on?: Writer) =>
    store.swap(key(id), seen, next, Math.max(1, secondsLeft(next)), on);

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

  /**
   * Gives the order to this scan, once: only the first yes gets it, and one scan never gets two.
   * Order and scan are written together. `direct`: without a question (decision 86). Null when
   * the order or the scan was taken meanwhile.
   */
  async function take(
    id: string,
    order: Order,
    reserve: Reserve,
    direct: false | "unopened" | "picked" = false,
  ): Promise<ScanResult | null> {
    if (order.confirmedAt) return null;
    const giveBack = await reserve();
    if (!giveBack) return { view: { state: "type" } };
    let won: Order | null = null;
    try {
      for (let attempt = 0; attempt < 8 && !won; attempt += 1) {
        const seen = await read(id);
        // Taken, or refused while this was on its way
        if (!seen || seen.value.mine || seen.value.refused.includes(order.id)) break;
        const next: Scan = {
          ...seen.value,
          orderId: order.id,
          mine: true,
          ...(direct ? { auto: true } : {}),
        };
        const result = await db
          .transaction(async (tx) => {
            const saved = await confirmFirst(tx, order, direct);
            if (saved && !(await save(id, seen, next, tx))) throw new ScanChanged();
            return saved;
          })
          .catch((error: unknown) => {
            if (error instanceof ScanChanged) return "again" as const;
            throw error;
          });
        if (result === null) break;
        if (result !== "again") won = result;
      }
    } finally {
      if (!won) await giveBack();
    }
    if (!won) return null;
    await live.publishStaff(won, "confirmed");
    return { order: won, auto: direct !== false };
  }

  /**
   * Nobody else could mean this order: it waits for its first scan, staff did not skip it, and
   * no other phone here still waits for an order. A phone that scanned before the restaurant
   * asked for the place is asked first: its yes then asks for that.
   */
  async function sure(id: string, scan: Scan, order: Order): Promise<boolean> {
    if (order.scannedAt || order.skippedAt) return false;
    const phones = await store.others<Scan>(
      "scan:",
      key(id),
      { branchId: scan.branchId, orderId: null, refused: [] },
      SCAN_SECONDS - WAITING_PHONE_SECONDS,
    );
    if (phones.some((p) => !p.mine && !p.wanted && p.refused.length === 0)) return false;
    if (scan.inside) return true;
    const [branch] = await db
      .select({ settings: schema.branches.settings })
      .from(schema.branches)
      .where(eq(schema.branches.id, scan.branchId));
    return !!branch && !branchSettingsSchema.parse(branch.settings).place;
  }

  /**
   * "Not my number" about an order that opened without a question: it waits for its scan again,
   * under a new token, so this phone can't follow it and gets no alert for it. Not when
   * somebody else said it is theirs meanwhile (`scannedAt` moved on), nor once it is ready.
   */
  async function giveBackOrder(tx: Writer, orderId: string) {
    const o = schema.orders;
    const [row] = await tx
      .update(o)
      .set({
        confirmedAt: null,
        scannedAt: sql`case when exists (${store.having("scan:", "orderId", orderId)}) then ${o.scannedAt} end`,
        publicToken: generatePublicToken(),
      })
      .where(
        and(
          eq(o.id, orderId),
          eq(o.status, "WAITING"),
          eq(o.scannedAt, o.confirmedAt),
          // Called ready once: a friend may have joined it then
          eq(o.readyCycle, 0),
        ),
      )
      .returning();
    if (row) {
      await tx.delete(schema.subscriptions).where(eq(schema.subscriptions.orderId, orderId));
    }
    return row ?? null;
  }

  /** What this scan shows now, after `changed`. Null when the scan is unknown or too old. */
  async function settle(
    id: string,
    reserve: Reserve,
    changed: (scan: Scan) => Scan = (scan) => scan,
  ): Promise<ScanResult | null> {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const seen = await read(id);
      if (!seen) return null;
      const scan = changed(seen.value);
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
        if (scan.mine && order) return { order, auto: scan.auto === true };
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
        if (scan.direct && (await sure(id, scan, found))) {
          const taken = await take(id, found, reserve, "unopened");
          if (taken) return taken;
          continue;
        }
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
      { inside = false, direct = false } = {},
    ): Promise<{ scan: string; result: ScanResult }> {
      // The direct way gives nothing yet: an answer lost on its way would lose the order with
      // it. The page asks at once with this id, and may ask again
      const id = newTicket();
      const record: Scan = {
        branchId: branch.id,
        serviceDate: serviceDateFor(branch.timezone, new Date()),
        startedAt: Date.now(),
        ...(inside ? { inside: true } : {}),
        ...(direct ? { direct: true } : {}),
        orderId: null,
        refused: [],
      };
      await store.swap(key(id), null, record, SCAN_SECONDS);
      if (direct) return { scan: id, result: { view: { state: "early" } } };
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
        if (!seen || !orderId) return settle(id, reserve);
        const { mine, auto, ...scan } = seen.value;
        if (mine && !auto) return settle(id, reserve);
        const order = await orderOf(orderId);
        if (order?.number !== number) return settle(id, reserve);
        // It is ready and calls this phone: nothing to give back
        if (auto && order.status !== "WAITING") return settle(id, reserve);
        const refused = [...scan.refused, orderId];
        const next = { ...scan, orderId: null, refused };
        if (auto) {
          // Together: an order is never left with a phone that said no
          const done = await db
            .transaction(async (tx) => {
              if (!(await save(id, seen, next, tx))) return null;
              const back = await giveBackOrder(tx, orderId);
              if (back) return { back };
              // Called ready at this very moment: it stays with this phone, which rings
              const [now] = await tx
                .select({ status: schema.orders.status })
                .from(schema.orders)
                .where(eq(schema.orders.id, orderId));
              if (now?.status === "READY") throw new ScanChanged();
              return { back };
            })
            .catch((error: unknown) => {
              if (error instanceof ScanChanged) return null;
              throw error;
            });
          if (!done) continue;
          if (done.back) await live.publishStaff(done.back, "unscanned");
          return settle(id, reserve);
        }
        if (!(await save(id, seen, next))) continue;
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
      // One tap is enough: they read their number and chose it
      if (order && scan.direct) {
        return (await take(id, order, reserve, "picked")) ?? settle(id, reserve);
      }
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
