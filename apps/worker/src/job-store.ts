// The to-do list in Postgres (docs/plans/2026-12-24-supabase.md): work that must happen later
// or outside a request. A job is taken with a lock that runs out, so one left behind by a
// crash is taken again: delivery is at least once, and every handler must be harmless to
// repeat (CLAUDE.md rule 3). All times are the database's clock, so several machines agree.
import { schema, sql, type Database } from "@ordorago/db";

export interface ClaimedJob {
  id: number;
  key: string;
  name: string;
  data: unknown;
  /** Counting this one. Also names this claim: only its holder can finish the job. */
  attempts: number;
}

/**
 * A job is held this long; `extendJob` renews it while the work goes on. Longer than the 30
 * seconds after which a send left behind by a crash may be repeated (push.ts), or the job
 * would come back too early to do it.
 */
export const LOCK_MS = 40_000;

const inMs = (ms: number) => sql`now() + make_interval(secs => ${ms / 1000}::float8)`;

/** Adds a job unless one with this key exists already (waiting, done or failed). */
export async function addJob(
  db: Database,
  job: { key: string; name: string; data: Record<string, unknown>; delayMs?: number },
) {
  await db
    .insert(schema.jobs)
    .values({ key: job.key, name: job.name, data: job.data, runAt: inMs(job.delayMs ?? 0) })
    .onConflictDoNothing({ target: schema.jobs.key });
}

/** Takes up to `limit` due jobs, oldest first. Two workers never take the same one. */
export async function claimJobs(
  db: Database,
  limit: number,
  options: { lockMs?: number; only?: readonly string[]; except?: readonly string[] } = {},
): Promise<ClaimedJob[]> {
  const { lockMs = LOCK_MS, only, except } = options;
  const rows = await db
    .update(schema.jobs)
    .set({ lockedUntil: inMs(lockMs), attempts: sql`${schema.jobs.attempts} + 1` })
    .where(
      sql`${schema.jobs.id} = any(array(
        select id from jobs
        where done_at is null and failed_at is null and run_at <= now()
          and (locked_until is null or locked_until <= now())
          ${only ? sql`and name in ${only}` : sql``}
          ${except ? sql`and name not in ${except}` : sql``}
        order by run_at, id
        limit ${limit}
        for update skip locked
      ))`,
    )
    .returning();
  return rows
    .sort((a, b) => a.runAt.getTime() - b.runAt.getTime() || a.id - b.id)
    .map(({ id, key, name, data, attempts }) => ({ id, key, name, data, attempts }));
}

/** This claim, and only while nobody else took the job over. */
const held = (job: ClaimedJob) =>
  sql`${schema.jobs.id} = ${job.id} and ${schema.jobs.attempts} = ${job.attempts}
    and ${schema.jobs.doneAt} is null and ${schema.jobs.failedAt} is null`;

/** Holds the job longer. Does nothing once it was given back: that would hide it again. */
export async function extendJob(db: Database, job: ClaimedJob, lockMs = LOCK_MS) {
  await db
    .update(schema.jobs)
    .set({ lockedUntil: inMs(lockMs) })
    .where(sql`${held(job)} and ${schema.jobs.lockedUntil} is not null`);
}

export async function finishJob(db: Database, job: ClaimedJob) {
  await db
    .update(schema.jobs)
    .set({ doneAt: sql`now()`, lockedUntil: null, error: null })
    .where(held(job));
}

/** Gives the job back, to run again in `delayMs`. */
export async function returnJob(
  db: Database,
  job: ClaimedJob,
  delayMs: number,
  error: string | null = null,
) {
  await db
    .update(schema.jobs)
    .set({ runAt: inMs(delayMs), lockedUntil: null, error })
    .where(held(job));
}

/** Gives up on the job. */
export async function failJob(db: Database, job: ClaimedJob, error: string) {
  await db
    .update(schema.jobs)
    .set({ failedAt: sql`now()`, lockedUntil: null, error })
    .where(held(job));
}

/** Deletes jobs done more than 24 hours ago and those that failed more than 7 days ago. */
export async function purgeOldJobs(db: Database): Promise<number> {
  const result = await db.execute(sql`
    delete from jobs
    where done_at < now() - interval '24 hours' or failed_at < now() - interval '7 days'
  `);
  return result.count;
}
