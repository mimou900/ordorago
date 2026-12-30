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
  isNotNull,
  isNull,
  notExists,
  schema,
  sql,
  type Database,
} from "@ordorago/db";
import {
  ACCEPT_UNDO_MS,
  ARRIVAL_IDLE_MS,
  ARRIVAL_MAX_MS,
  arrivalFormat,
  arrivalRoom,
  nextArrivalNumber,
} from "@ordorago/shared/arrivals";
import { nextOrderNumber, numbersIn, parseOrderNumber } from "@ordorago/shared/number-format";
import { cancel, type Actor } from "@ordorago/shared/orders";
import { branchSettingsSchema } from "@ordorago/shared/schemas";
import { serviceDateFor } from "@ordorago/shared/service-date";
import { ApiError, isUniqueViolation } from "./errors.ts";
import type { Live } from "./live/index.ts";
import { newTicket, TICKET } from "./order-qr.ts";
import { isPaused, paused } from "./review.ts";

type Branch = typeof schema.branches.$inferSelect;
type Order = typeof schema.orders.$inferSelect;
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

const a = schema.arrivals;
const s = schema.subscriptions;
/**
 * The key's exact shape: 22 base64url characters. The iPhone app of 2026-12 knows only scan ids,
 * so its phones hold one of those: as random as any other scan's.
 */
const KEY = /^[A-Za-z0-9_-]{22}$/;
const isKey = (key: string) => KEY.test(key) || TICKET.test(key);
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

  /** Its number is free again, and the hash of its address goes. */
  const closed = { closedAt: sql`now()`, address: null };
  const openPhones = (branchId: string) =>
    and(eq(a.branchId, branchId), isNull(a.orderId), isNull(a.closedAt));

  /** What the counter's numbers look like, and how many there are. */
  function numbersOf(settings: unknown) {
    const { numberFormat, orderQr } = branchSettingsSchema.parse(settings);
    const own = arrivalFormat(numberFormat.kind === "prefix" ? numberFormat.prefix : null);
    return orderQr === "staff"
      ? {
          room: arrivalRoom(own.max),
          next: (last: string | null, taken: ReadonlySet<string>) =>
            nextArrivalNumber(own, last, taken),
        }
      : {
          room: arrivalRoom(numbersIn(numberFormat)),
          next: (last: string | null, taken: ReadonlySet<string>) =>
            nextOrderNumber(numberFormat, last, taken),
        };
  }

  /** One at a time for each counter, until the transaction ends. */
  const oneAtATime = (tx: Tx, branchId: string) =>
    tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`arrivals:${branchId}`}, 0))`);

  /**
   * The next free number, held by this row. `phone` null: a customer without one, whom staff can
   * always add: with every number waiting on a phone, the oldest phone gives up its place.
   */
  async function give(branch: Branch, phone: { key: string; address: string } | null) {
    if (await isPaused(db, branch.id)) throw paused();
    const serviceDate = serviceDateFor(branch.timezone, new Date());
    return db.transaction(async (tx) => {
      // Two phones never want the same number, and nobody slips past the limits
      await oneAtATime(tx, branch.id);
      // The owner may have changed how the counter works while this phone waited its turn: it
      // asks again, the new way
      const [now] = await tx
        .select({ settings: schema.branches.settings })
        .from(schema.branches)
        .where(eq(schema.branches.id, branch.id));
      if (!now || !scansFirst(now.settings)) throw busy();
      const { room, next } = numbersOf(now.settings);
      await tx
        .update(a)
        .set(closed)
        .where(
          and(
            openPhones(branch.id),
            sql`(${a.seenAt} <= ${ago(ARRIVAL_IDLE_MS)} or ${a.createdAt} <= ${ago(ARRIVAL_MAX_MS)})`,
          ),
        );
      const waiting = await tx
        .select({ id: a.id, number: a.number, address: a.address })
        .from(a)
        .where(openPhones(branch.id))
        .orderBy(a.createdAt, a.number);
      if (phone) {
        const mine = waiting.filter((w) => w.address === phone.address).length;
        if (waiting.length >= room.places || mine >= room.perAddress) throw busy();
      }
      const openOrders = await tx
        .select({ number: schema.orders.number })
        .from(schema.orders)
        .where(
          and(
            eq(schema.orders.branchId, branch.id),
            eq(schema.orders.serviceDate, serviceDate),
            inArray(schema.orders.status, ["WAITING", "READY"]),
          ),
        );
      const taken = new Set([...waiting, ...openOrders].map((o) => o.number));
      const [last] = await tx
        .select({ number: a.number })
        .from(a)
        .where(and(eq(a.branchId, branch.id), eq(a.serviceDate, serviceDate)))
        .orderBy(desc(a.createdAt), desc(a.number))
        .limit(1);
      const [lastOrder] = last
        ? []
        : await tx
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
      let number = next(last?.number ?? lastOrder?.number ?? null, taken);
      if (!number && !phone) {
        for (const phone of waiting) {
          if (openOrders.some((o) => o.number === phone.number)) continue;
          const [free] = await tx
            .update(a)
            .set(closed)
            // Not one another tablet accepted at this very moment
            .where(and(eq(a.id, phone.id), openPhones(branch.id)))
            .returning({ number: a.number });
          if (free) {
            number = free.number;
            break;
          }
        }
      }
      if (!number) throw busy();
      const [row] = await tx
        .insert(a)
        .values({
          branchId: branch.id,
          serviceDate,
          number,
          key: phone?.key ?? null,
          address: phone?.address ?? null,
        })
        // An undo gave this number back at this very moment
        .onConflictDoNothing()
        .returning();
      if (!row) throw busy();
      return row;
    });
  }

  async function look(key: string): Promise<ArrivalState | null> {
    if (!isKey(key)) return null;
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

    /**
     * A phone scanned: its key and its number. `address`: a keyed hash of where it is. `scanId`:
     * the key looks like a scan's, for the iPhone app.
     */
    async start(
      branch: Branch,
      address: string,
      scanId = false,
    ): Promise<{ key: string; number: string }> {
      const key = scanId ? newTicket() : generatePublicToken();
      const { number } = await give(branch, { key, address });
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
      if (!isKey(key)) return false;
      const [news] = await db
        .update(a)
        .set({ ringsAt: sql`now()` })
        .where(and(eq(a.key, key), isNull(a.ringsAt)))
        .returning();
      if (!news) {
        // Said before, which is fine, but no news for the staff screens
        const [known] = await db.select({ id: a.id }).from(a).where(eq(a.key, key));
        return Boolean(known);
      }
      // One that still waits says so when it is accepted
      if (news.orderId) {
        await live.publishStaff({ id: news.orderId, branchId: news.branchId }, "rings");
      }
      return true;
    },

    /** The location works another way from now on: nobody would see these phones any more. */
    async closeAll(branchId: string) {
      await db.transaction(async (tx) => {
        await oneAtATime(tx, branchId);
        await tx.update(a).set(closed).where(openPhones(branchId));
      });
    },

    /**
     * Of these orders, those whose phone nobody touched: it can't ring, so staff call out. One
     * with verified web alerts rings by itself: a browser gives those only after its owner said
     * yes. The iPhone app's prove a working address, not that the phone may make a sound, so its
     * customers are always called, too often rather than not at all.
     */
    async silent(orderIds: readonly string[]): Promise<ReadonlySet<string>> {
      if (orderIds.length === 0) return new Set();
      const rows = await db
        .select({ orderId: a.orderId })
        .from(a)
        .where(
          and(
            inArray(a.orderId, [...orderIds]),
            isNull(a.ringsAt),
            sql`${a.key} is not null`,
            notExists(
              db
                .select({ id: s.id })
                .from(s)
                .where(
                  and(
                    eq(s.orderId, a.orderId),
                    eq(s.channel, "webpush"),
                    isNotNull(s.verifiedAt),
                    isNull(s.revokedAt),
                  ),
                ),
            ),
          ),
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
          .set({ orderId: order.id, acceptedAt: sql`now()`, address: null })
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
     * again. The iPhone app of 2026-12 can't go back from an order: it says cancelled and scans
     * again, so its old number goes rather than wait with nobody behind it. Not once it was called, or later: then it is a real order.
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
              // The next order needs this phone's word again: its alerts went with this one
              ringsAt: null,
              ...(arrival.key && !TICKET.test(arrival.key)
                ? { seenAt: sql`now()` }
                : { closedAt: sql`now()` }),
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
