// Committing READY after its 3-second window: the delayed job, and a sweep for jobs that
// were lost. Both go through applyOrderTransition, so the order, its event and its outbox
// row are written together, and the row lock makes a double run commit once.
import { applyOrderTransition, schema, sql, type Database } from "@ordorago/db";
import { commitReady, type Actor } from "@ordorago/shared/orders";
import type { CommitReadyData } from "./queue.ts";

const system: Actor = { kind: "system" };

export type CommitOutcome =
  /** READY is now committed, with its event and outbox row. */
  | { result: "committed" }
  /** Nothing to do: undone, cancelled, expired, already committed, or the order is gone. */
  | { result: "skipped"; reason: string }
  /** The job ran before the window ended (clock skew between machines): run it again then. */
  | { result: "too_early"; retryAt: number };

export async function runCommitReady(
  db: Database,
  data: CommitReadyData,
  now: Date = new Date(),
): Promise<CommitOutcome> {
  const outcome = await applyOrderTransition(db, data.orderId, (s) =>
    // A job from an earlier window (undo, then READY again) is not this window's job: the
    // new window has its own, so this one stops here instead of waiting for it
    s.readyPendingUntil !== null && s.readyPendingUntil.getTime() !== data.pendingUntil
      ? { ok: false, error: { code: "not_pending" } }
      : commitReady(s, now, system),
  );
  if (outcome.ok) return { result: "committed" };
  if (outcome.error.code === "window_open")
    return { result: "too_early", retryAt: data.pendingUntil };
  return { result: "skipped", reason: outcome.error.code };
}

/**
 * Commits every pending READY whose window ended more than `graceMs` ago. Normally the
 * delayed job has done it already and this finds nothing; it matters only if the job was
 * lost or gave up. Returns how many orders it committed.
 */
export async function sweepPendingReady(
  db: Database,
  now: Date = new Date(),
  graceMs = 5_000,
): Promise<number> {
  const cutoff = new Date(now.getTime() - graceMs);
  const due = await db
    .select({ id: schema.orders.id })
    .from(schema.orders)
    .where(
      sql`${schema.orders.status} = 'WAITING' and ${schema.orders.readyPendingUntil} <= ${cutoff.toISOString()}::timestamptz`,
    )
    .limit(500);
  // One at a time: each is its own transaction, and another worker may commit or undo it
  // in between, in which case the transition is refused and nothing is written
  const outcomes = [];
  for (const { id } of due) {
    outcomes.push(await applyOrderTransition(db, id, (s) => commitReady(s, now, system)));
  }
  return outcomes.filter((o) => o.ok).length;
}
