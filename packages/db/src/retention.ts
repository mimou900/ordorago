// Retention for the audit log (Blueprint §10). order_events rows are kept for 24 months and
// then deleted by this job, the only code allowed to delete them: the trigger in migration
// 0002 accepts a DELETE only inside a transaction that set `ordorago.retention_purge`, and
// only for rows older than the same 24 months. Scheduled daily by the worker (Phase 1).
import { sql } from "drizzle-orm";
import type { Database } from "./client.ts";

/** Keep in step with the interval in migrations/0002_order_events_retention.sql. */
export const ORDER_EVENTS_RETENTION_MONTHS = 24;

/** CLAUDE.md rule 4: push endpoints and phone numbers go 24 hours after the order closes. */
export const ENDPOINT_RETENTION_HOURS = 24;

/**
 * Deletes the ways to reach customers of orders closed more than 24 hours ago. Their
 * notification records stay (status, kind, cycle), with the link to the endpoint cleared.
 * Returns how many were deleted. Run hourly by the worker.
 */
export async function purgeClosedOrderEndpoints(db: Database): Promise<number> {
  const result = await db.execute(sql`
    delete from subscriptions
    where order_id in (
      select id from orders
      where closed_at is not null
        and closed_at < now() - make_interval(hours => ${ENDPOINT_RETENTION_HOURS})
    )
  `);
  return result.count;
}

/**
 * Deletes limits whose window ended, short-lived values past their time, and sign-in codes an
 * hour after they expired, and scans of the day before. Run hourly.
 */
export async function purgeExpiredHelpers(db: Database): Promise<number> {
  const limits = await db.execute(sql`delete from rate_limits where resets_at <= now()`);
  const values = await db.execute(sql`delete from short_lived where expires_at <= now()`);
  const codes = await db.execute(
    sql`delete from verification where expires_at < now() - interval '1 hour'`,
  );
  // Phones that scanned first (decision 91): of no use once their day is over
  const arrivals = await db.execute(
    sql`delete from arrivals where created_at < now() - interval '24 hours'`,
  );
  return limits.count + values.count + codes.count + arrivals.count;
}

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
