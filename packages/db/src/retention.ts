// Retention for the audit log (Blueprint §10). order_events rows are kept for 24 months and
// then deleted by this job, the only code allowed to delete them: the trigger in migration
// 0002 accepts a DELETE only inside a transaction that set `ordorago.retention_purge`, and
// only for rows older than the same 24 months. Scheduled daily by the worker (Phase 1).
import { sql } from "drizzle-orm";
import type { Database } from "./client.ts";

/** Keep in step with the interval in migrations/0002_order_events_retention.sql. */
export const ORDER_EVENTS_RETENTION_MONTHS = 24;

export async function purgeExpiredOrderEvents(db: Database) {
  return db.transaction(async (tx) => {
    // Transaction-local: the flag disappears at commit or rollback
    await tx.execute(sql`select set_config('ordorago.retention_purge', 'on', true)`);
    const cutoff = sql`now() - make_interval(months => ${ORDER_EVENTS_RETENTION_MONTHS})`;

    // Outbox rows point at events, so they go first
    const outboxRows = await tx.execute(sql`
      delete from outbox
      where event_id in (select id from order_events where created_at < ${cutoff})
    `);
    const eventRows = await tx.execute(sql`
      delete from order_events where created_at < ${cutoff}
    `);
    return { events: eventRows.count, outbox: outboxRows.count };
  });
}
