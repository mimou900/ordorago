// Scan first (decision 91): a phone scans, gets a number at once, and waits until the counter
// accepts it. Only then is there an order. The phone holds a random key; staff see the number.
import {
  and,
  applyOrderTransition,
  desc,
  eq,
  generatePublicToken,
  gt,
  inArray,
  insertOrder,
  isNull,
  schema,
  sql,
  type Database,
} from "@ordorago/db";
import {
  ACCEPT_UNDO_MS,
  ARRIVAL_IDLE_MS,
  ARRIVAL_MAX_MS,
  ARRIVALS_MAX,
  arrivalFormat,
  nextArrivalNumber,
} from "@ordorago/shared/arrivals";
import { nextOrderNumber, parseOrderNumber } from "@ordorago/shared/number-format";
import { cancel, type Actor } from "@ordorago/shared/orders";
import { branchSettingsSchema } from "@ordorago/shared/schemas";
import { serviceDateFor } from "@ordorago/shared/service-date";
import { ApiError, isUniqueViolation } from "./errors.ts";
import type { Live } from "./live/index.ts";
import { isPaused, paused } from "./review.ts";

type Branch = typeof schema.branches.$inferSelect;
type Order = typeof schema.orders.$inferSelect;
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

const a = schema.arrivals;
/** The key's exact shape: 22 base64url characters. */
const KEY = /^[A-Za-z0-9_-]{22}$/;
/** The page says it is still there at most this often: one write a minute, not one a look. */
const SEEN_EVERY_MS = 60_000;

const ago = (ms: number) => sql`now() - make_interval(secs => ${ms / 1000}::float8)`;
const busy = () =>
  new ApiError(429, "branch_busy", "Lots of orders right now. Try again in a moment.");
const gone = () => new ApiError(409, "arrival_gone", "This customer left. Ask them to scan again.");

/** What the phone shows: its number, or the order it became. */
export type ArrivalState = { number: string; branchId: string } | { order: Order };

export type Arrivals = ReturnType<typeof createArrivals>;

export const scansFirst = (settings: unknown) =>
  branchSettingsSchema.parse(settings).counter === "first";

export function createArrivals(deps: { db: Database; live: Live }) {
  const { db, live } = deps;

  const stillWaiting = (branchId: string) =>
    and(
      eq(a.branchId, branchId),
      isNull(a.orderId),
      isNull(a.closedAt),
      gt(a.seenAt, ago(ARRIVAL_IDLE_MS)),
      gt(a.createdAt, ago(ARRIVAL_MAX_MS)),
    );

  /** Frees the numbers of phones that left. */
  const closeOld = (branchId: string) =>
    db
      .update(a)
      .set({ closedAt: sql`now()` })
      .where(
        and(
          eq(a.branchId, branchId),
          isNull(a.orderId),
          isNull(a.closedAt),
          sql`(${a.seenAt} <= ${ago(ARRIVAL_IDLE_MS)} or ${a.createdAt} <= ${ago(ARRIVAL_MAX_MS)})`,
        ),
      );

  /** The next free number, held by this row. `key` null: a customer without a phone. */
  async function give(branch: Branch, key: string | null) {
    if (await isPaused(db, branch.id)) throw paused();
    const { numberFormat, orderQr } = branchSettingsSchema.parse(branch.settings);
    const receipts = orderQr === "staff";
    const letters = arrivalFormat(numberFormat.kind === "prefix" ? numberFormat.prefix : null);
    const serviceDate = serviceDateFor(branch.timezone, new Date());
    await closeOld(branch.id);
    // Two phones at the same moment want the same number: the second one looks again
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const waiting = await db
        .select({ number: a.number, key: a.key })
        .from(a)
        .where(and(eq(a.branchId, branch.id), isNull(a.orderId), isNull(a.closedAt)));
      if (key !== null && waiting.length >= ARRIVALS_MAX) throw busy();
      const open = await db
        .select({ number: schema.orders.number })
        .from(schema.orders)
        .where(
          and(
            eq(schema.orders.branchId, branch.id),
            eq(schema.orders.serviceDate, serviceDate),
            inArray(schema.orders.status, ["WAITING", "READY"]),
          ),
        );
      const taken = new Set([...waiting, ...open].map((o) => o.number));
      const [last] = await db
        .select({ number: a.number })
        .from(a)
        .where(and(eq(a.branchId, branch.id), eq(a.serviceDate, serviceDate)))
        .orderBy(desc(a.createdAt), desc(a.number))
        .limit(1);
      const [lastOrder] =
        last || receipts
          ? []
          : await db
              .select({ number: schema.orders.number })
              .from(schema.orders)
              .where(
                and(
                  eq(schema.orders.branchId, branch.id),
                  eq(schema.orders.serviceDate, serviceDate),
                ),
              )
              .orderBy(desc(schema.orders.createdAt))
              .limit(1);
      const number = receipts
        ? nextArrivalNumber(letters, last?.number ?? null, taken)
        : nextOrderNumber(numberFormat, last?.number ?? lastOrder?.number ?? null, taken);
      if (!number) throw busy();
      const [row] = await db
        .insert(a)
        .values({ branchId: branch.id, serviceDate, number, key })
        .onConflictDoNothing()
        .returning();
      if (row) return row;
    }
    throw busy();
  }

  async function look(key: string): Promise<ArrivalState | null> {
    if (!KEY.test(key)) return null;
    const [row] = await db
      .select({
        arrival: a,
        order: schema.orders,
        old: sql<boolean>`${a.createdAt} <= ${ago(ARRIVAL_MAX_MS)}`,
        left: sql<boolean>`${a.seenAt} <= ${ago(ARRIVAL_IDLE_MS)}`,
        quiet: sql<boolean>`${a.seenAt} <= ${ago(SEEN_EVERY_MS)}`,
      })
      .from(a)
      .leftJoin(schema.orders, eq(schema.orders.id, a.orderId))
      .where(eq(a.key, key));
    if (!row) return null;
    if (row.order) return { order: row.order };
    const { id, number, branchId, closedAt } = row.arrival;
    if (closedAt || row.old) return null;
    if (row.quiet) {
      await db
        .update(a)
        .set({ seenAt: sql`now()` })
        .where(and(eq(a.id, id), isNull(a.closedAt)));
      // It had left the staff screen: the phone was locked for a while
      if (row.left) await live.publishArrivals(branchId);
    }
    return { number, branchId };
  }

  return {
    look,

    /** A phone scanned: its key and its number. */
    async start(branch: Branch): Promise<{ key: string; number: string }> {
      const key = generatePublicToken();
      const { number } = await give(branch, key);
      await live.publishArrivals(branch.id);
      return { key, number };
    },

    /** The phones that wait, the first one first. */
    async waiting(branchId: string) {
      return (
        db
          .select({ id: a.id, number: a.number, createdAt: a.createdAt })
          .from(a)
          // Without a phone: accepted in the same moment, never in this list
          .where(and(stillWaiting(branchId), sql`${a.key} is not null`))
          .orderBy(a.createdAt, a.number)
      );
    },

    /** Somebody touched the page: the browser lets it ring now. */
    async rings(key: string): Promise<boolean> {
      if (!KEY.test(key)) return false;
      const [row] = await db
        .update(a)
        .set({ ringsAt: sql`coalesce(${a.ringsAt}, now())` })
        .where(eq(a.key, key))
        .returning();
      // One that still waits says so when it is accepted
      if (row?.orderId) {
        await live.publishStaff({ id: row.orderId, branchId: row.branchId }, "rings");
      }
      return Boolean(row);
    },

    /** Of these orders, those whose phone nobody touched: it can't ring, so staff call out. */
    async silent(orderIds: readonly string[]): Promise<ReadonlySet<string>> {
      if (orderIds.length === 0) return new Set();
      const rows = await db
        .select({ orderId: a.orderId })
        .from(a)
        .where(
          and(inArray(a.orderId, [...orderIds]), isNull(a.ringsAt), sql`${a.key} is not null`),
        );
      return new Set(rows.flatMap((r) => (r.orderId ? [r.orderId] : [])));
    },

    /**
     * The counter takes the order. `typed`: the receipt's number, where the till prints one; the
     * phone shows it from now on. Order and arrival are written together, so a phone is never
     * accepted twice.
     */
    async accept(branch: Branch, id: string, typed: string | undefined, actor: Actor) {
      const { numberFormat, orderQr } = branchSettingsSchema.parse(branch.settings);
      if (await isPaused(db, branch.id)) throw paused();
      const now = new Date();
      const result = await db.transaction(async (tx) => {
        const [arrival] = await tx
          .select()
          .from(a)
          .where(and(eq(a.id, id), eq(a.branchId, branch.id)))
          .for("update");
        if (!arrival) throw gone();
        if (arrival.orderId) {
          // Another tablet, or a second tap
          const [order] = await tx
            .select()
            .from(schema.orders)
            .where(eq(schema.orders.id, arrival.orderId));
          return { order: order as Order, created: false };
        }
        // A page that went quiet a moment ago may still be accepted: its number is still held
        if (arrival.closedAt) throw gone();
        const own = parseOrderNumber(arrival.number, numberFormat);
        const receipt = typed === undefined ? own : parseOrderNumber(typed, numberFormat);
        if (!receipt.ok || (typed === undefined && orderQr === "staff")) {
          throw new ApiError(
            400,
            "number_out_of_format",
            "This number does not match the location's order numbers.",
            { reason: receipt.ok ? "empty" : receipt.error },
          );
        }
        // The same transaction: a savepoint inside it
        const { order, created } = await insertOrder(tx as unknown as Database, {
          branchId: branch.id,
          number: receipt.number,
          serviceDate: serviceDateFor(branch.timezone, now),
          source: "staff",
          actor,
          now,
        });
        // Most likely a slip: never let one customer's phone follow another one's order
        if (!created) throw new ApiError(409, "number_taken", "This number is already open.");
        const mine = arrival.key
          ? { scannedAt: sql`now()`, confirmedAt: sql`now()` }
          : // Nobody follows it: staff call the number
            { skippedAt: sql`now()` };
        const [saved] = await tx
          .update(schema.orders)
          .set(mine)
          .where(eq(schema.orders.id, order.id))
          .returning();
        await tx
          .update(a)
          .set({ orderId: order.id, acceptedAt: sql`now()` })
          .where(eq(a.id, id));
        return { order: saved as Order, created: true };
      });
      if (result.created) {
        await live.publishStaff(result.order, "created");
        await live.publishArrivals(branch.id);
      }
      return result;
    },

    /** A customer without a phone: a number at once, for staff to say and to call. */
    async withoutPhone(branch: Branch, actor: Actor) {
      const { id } = await give(branch, null);
      return this.accept(branch, id, undefined, actor);
    },

    /**
     * "Undo" just after an accept: the order is cancelled and the phone waits at the counter
     * again. Not once it was called, or later: then it is a real order.
     */
    async undo(order: Order, actor: Actor) {
      const late = () => new ApiError(409, "undo_window_over", "Too late to undo.");
      try {
        await db.transaction(async (tx: Tx) => {
          const [arrival] = await tx
            .select()
            .from(a)
            .where(and(eq(a.orderId, order.id), gt(a.acceptedAt, ago(ACCEPT_UNDO_MS))))
            .for("update");
          if (!arrival) throw late();
          const result = await applyOrderTransition(tx as unknown as Database, order.id, (state) =>
            state.status === "WAITING" && !state.readyPendingUntil && state.readyCycle === 0
              ? cancel(state, new Date(), actor, { confirmed: true, reason: "other" })
              : { ok: false, error: { code: "order_closed" } },
          );
          if (!result.ok) throw late();
          // It never was an order: no alert about it, and it doesn't count for the plan
          await tx.delete(schema.subscriptions).where(eq(schema.subscriptions.orderId, order.id));
          await tx
            .update(schema.orders)
            .set({ confirmedAt: null })
            .where(eq(schema.orders.id, order.id));
          await tx
            .update(a)
            .set({
              orderId: null,
              acceptedAt: null,
              ...(arrival.key ? { seenAt: sql`now()` } : { closedAt: sql`now()` }),
            })
            .where(eq(a.id, arrival.id));
        });
      } catch (error) {
        if (isUniqueViolation(error)) throw late();
        throw error;
      }
      await live.publishStaff(order, "unaccepted");
      await live.publishArrivals(order.branchId);
    },
  };
}
