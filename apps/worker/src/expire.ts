// Closing orders nobody collected (Task 19, CLAUDE.md rule 11): an open order expires at its
// branch's auto-close time, `autoCloseHours` after it was created. Each goes through the
// state machine in its own transaction (order, event and outbox row together, rule 2), so the
// customer page, the staff queue and the counter screen hear of it, and the 24-hour clean-up
// of push endpoints counts from the moment it closed.
import { applyOrderTransition, schema, sql, type Database } from "@ordorago/db";
import { expire, type Actor } from "@ordorago/shared/orders";

const system: Actor = { kind: "system" };
/** Branches created before the setting existed: the Blueprint's default. */
const DEFAULT_AUTO_CLOSE_HOURS = 4;
/** Per run; a backlog clears over the next runs. */
const BATCH = 500;

export async function expireDueOrders(db: Database, now: Date = new Date()): Promise<number> {
  const due = await db
    .select({ id: schema.orders.id })
    .from(schema.orders)
    .innerJoin(schema.branches, sql`${schema.branches.id} = ${schema.orders.branchId}`)
    .where(
      sql`${schema.orders.status} in ('WAITING', 'READY')
        and ${schema.orders.createdAt} <= ${now.toISOString()}::timestamptz
          - make_interval(hours => coalesce((${schema.branches.settings} ->> 'autoCloseHours')::int, ${DEFAULT_AUTO_CLOSE_HOURS}))`,
    )
    .orderBy(schema.orders.createdAt)
    .limit(BATCH);
  // One at a time: staff may collect or cancel it in between, and then the transition is
  // refused and nothing is written
  let expired = 0;
  for (const { id } of due) {
    const outcome = await applyOrderTransition(db, id, (s) => expire(s, now, system));
    if (outcome.ok) expired += 1;
  }
  return expired;
}
