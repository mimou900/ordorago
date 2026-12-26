// The App Store review counter (decision 51): Apple's reviewer joins an order at a counter
// where nobody works, so READY has to come on its own. On the branches named in
// REVIEW_BRANCH_IDS, an order that has waited a minute gets READY like a staff tap: a
// request with its 3-second window, then the commit. Both go through the state machine, each
// in its own transaction with its event and outbox row (rules 2 and 12), so the alert, the
// reminders and the order card behave exactly as at a real counter. Other branches are never
// touched, and with no branches named the job does nothing.
import { applyOrderTransition, schema, sql, type Database } from "@ordorago/db";
import { commitReady, requestReady, type Actor } from "@ordorago/shared/orders";
import { scheduleReadyCommit } from "./queue.ts";

const system: Actor = { kind: "system" };
/** How long a review order waits before READY: long enough to lock the phone. */
export const REVIEW_READY_AFTER_MS = 60_000;
/** Per run; a review counter never has more open orders than this. */
const BATCH = 50;

export type ReviewCounterRun = { requested: number; committed: number };

export async function advanceReviewOrders(
  db: Database,
  branchIds: readonly string[],
  now: Date = new Date(),
  readyAfterMs = REVIEW_READY_AFTER_MS,
): Promise<ReviewCounterRun> {
  if (branchIds.length === 0) return { requested: 0, committed: 0 };
  const branches = sql.join(
    branchIds.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  const at = now.toISOString();

  // READY taps whose 3-second window has ended: commit them (the alert goes out)
  const due = await db
    .select({ id: schema.orders.id })
    .from(schema.orders)
    .where(
      sql`${schema.orders.branchId} in (${branches}) and ${schema.orders.status} = 'WAITING'
        and ${schema.orders.readyPendingUntil} <= ${at}::timestamptz`,
    )
    .limit(BATCH);
  let committed = 0;
  for (const { id } of due) {
    const outcome = await applyOrderTransition(db, id, (s) => commitReady(s, now, system));
    if (outcome.ok) committed += 1;
  }

  // Orders that have waited long enough: tap READY, as staff would
  const waiting = await db
    .select({ id: schema.orders.id })
    .from(schema.orders)
    .where(
      sql`${schema.orders.branchId} in (${branches}) and ${schema.orders.status} = 'WAITING'
        and ${schema.orders.readyPendingUntil} is null
        and ${schema.orders.createdAt} <= ${at}::timestamptz - make_interval(secs => ${readyAfterMs / 1000})`,
    )
    .orderBy(schema.orders.createdAt)
    .limit(BATCH);
  let requested = 0;
  for (const { id } of waiting) {
    const outcome = await applyOrderTransition(db, id, (s) => requestReady(s, now, system));
    if (!outcome.ok) continue;
    requested += 1;
    // Like a tap on the tablet: the commit comes when the window ends, not at the next run
    const pendingUntil = outcome.value.state.readyPendingUntil?.getTime();
    if (pendingUntil) await scheduleReadyCommit(db, { orderId: id, pendingUntil }, now);
  }
  return { requested, committed };
}
