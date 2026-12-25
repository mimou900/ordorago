// A phone that scanned the one printed code (decision 63). Until its owner says "34 is mine",
// the phone holds only a random scan id and sees only a number: the order's private token comes
// with the confirmation. Which order it may open is decided in packages/shared/src/scan.ts.
import { and, eq, isNull, schema, sql, type Database } from "@ordorago/db";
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
  /** The order on the phone's screen, not confirmed yet. */
  orderId: string | null;
  refused: string[];
}

export type ScanView =
  | { state: "order"; number: string }
  | { state: "pick"; numbers: string[] }
  | { state: "early" }
  | { state: "type" };

/** What the phone shows, or the order it follows from now on. */
export type ScanResult = { view: ScanView } | { order: Order };

export type Scans = ReturnType<typeof createScans>;

/**
 * The customer's yes (or their typed number): counted once per order. Tells staff screens the
 * first time.
 */
export async function confirmOrder(db: Database, live: Live, order: Order): Promise<Order> {
  if (order.confirmedAt) return order;
  const [saved] = await db
    .update(schema.orders)
    .set({
      confirmedAt: sql`now()`,
      scannedAt: sql`coalesce(${schema.orders.scannedAt}, now())`,
    })
    .where(and(eq(schema.orders.id, order.id), isNull(schema.orders.confirmedAt)))
    .returning();
  if (saved) await live.publishStaff(saved, "confirmed");
  return saved ?? order;
}

export function createScans(deps: { db: Database; live: Live; store: ShortLived }) {
  const { db, live, store } = deps;
  const key = (id: string) => `scan:${id}`;

  const read = async (id: string) => (TICKET.test(id) ? store.get<Scan>(key(id)) : null);
  const save = (id: string, seen: Stored<Scan>, next: Scan) =>
    store.swap(key(id), seen, next, SCAN_SECONDS);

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

  /** What this scan shows now, after `change`. Null when the scan is unknown or too old. */
  async function settle(
    id: string,
    change: (scan: Scan) => Scan = (scan) => scan,
  ): Promise<ScanResult | null> {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const seen = await read(id);
      if (!seen) return null;
      const scan = change(seen.value);
      if (scan.orderId) {
        const [order] = await db
          .select()
          .from(schema.orders)
          .where(eq(schema.orders.id, scan.orderId));
        // Ready before they tapped: their phone rings, whatever they were about to say
        if (order?.status === "READY") {
          return { order: await confirmOrder(db, live, order) };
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
    look: (id: string) => settle(id),

    async start(branch: Branch): Promise<{ scan: string; result: ScanResult }> {
      const id = newTicket();
      const record: Scan = {
        branchId: branch.id,
        serviceDate: serviceDateFor(branch.timezone, new Date()),
        orderId: null,
        refused: [],
      };
      await store.swap(key(id), null, record, SCAN_SECONDS);
      return { scan: id, result: (await settle(id)) as ScanResult };
    },

    /** "Not my number." */
    async refuse(id: string) {
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const seen = await read(id);
        const orderId = seen?.value.orderId;
        if (!seen || !orderId) return settle(id);
        const refused = [...seen.value.refused, orderId];
        if (!(await save(id, seen, { ...seen.value, orderId: null, refused }))) continue;
        await release(orderId);
        return settle(id);
      }
      throw new Error("the scan kept changing");
    },

    /** A number offered to this phone. Anything else changes nothing. */
    async pick(id: string, typed: string) {
      const scan = (await read(id))?.value;
      if (!scan) return null;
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
      if (!order || !(await claim(order))) return settle(id);
      return settle(id, (now) => ({ ...now, orderId: order.id }));
    },

    /** "Yes, 34 is mine": the order to follow, or what to show when it is gone meanwhile. */
    async confirm(id: string): Promise<ScanResult | null> {
      const now = await settle(id);
      if (!now || "order" in now || now.view.state !== "order") return now;
      const orderId = (await read(id))?.value.orderId;
      const [order] = orderId
        ? await db.select().from(schema.orders).where(eq(schema.orders.id, orderId))
        : [];
      return order ? { order: await confirmOrder(db, live, order) } : now;
    },
  };
}
