// The worker's jobs: names, job data and how they are added to the `jobs` table. The API
// imports `scheduleReadyCommit` from here (Task 11) when staff tap READY.
import { schema, sql, type Database } from "@ordorago/db";
import { z } from "zod";
import { addJob } from "./job-store.ts";

export const JOB = {
  /** Commits a READY tap when its 3-second window ends (Blueprint §6). */
  commitReady: "commit-ready",
  /** Safety net: commits pending READYs whose job was lost or failed. */
  sweepPending: "sweep-pending",
  /** One web push alert: READY, a re-alert, the recall correction or cancelled (Task 15). */
  pushAlert: "push-alert",
  /** A first, quiet push to a new subscription: accepted means it is a real browser's. */
  pushVerify: "push-verify",
  /** The App Clip's order card (Live Activity) brought to the order's state (Task 20b). */
  pushCard: "push-card",
  /** Hourly: deletes push endpoints 24 h after their order closed (rule 4). */
  purgeEndpoints: "purge-endpoints",
  /** Every 5 minutes: closes orders past their branch's auto-close time (Task 19). */
  expireOrders: "expire-orders",
  /** Daily: deletes order history older than 24 months (Blueprint §11). */
  purgeEvents: "purge-events",
  /** Every 5 seconds: READY on its own at the App Store review counter (decision 51). */
  reviewCounter: "review-counter",
  /** Hourly: deletes finished jobs after 24 hours and failed ones after 7 days. */
  purgeJobs: "purge-jobs",
} as const;

/** Tries per job, counting the first, and the wait before the second; it doubles each time. */
export const RETRY = {
  [JOB.commitReady]: { attempts: 8, backoffMs: 500 },
  [JOB.pushAlert]: { attempts: 3, backoffMs: 2_000 },
  [JOB.pushCard]: { attempts: 3, backoffMs: 2_000 },
  [JOB.pushVerify]: { attempts: 3, backoffMs: 2_000 },
} as const;

/** Taken in their own lane, so slow push services never hold up a READY. */
export const URGENT_JOBS = [JOB.commitReady, JOB.sweepPending] as const;

/** Job data comes back from storage, so it is checked before use. */
export const commitReadyData = z.strictObject({
  orderId: z.uuid(),
  /** The order's `ready_pending_until` when the job was scheduled, as epoch milliseconds. */
  pendingUntil: z.number().int().positive(),
});
export type CommitReadyData = z.infer<typeof commitReadyData>;

export type RepeatingJob =
  | typeof JOB.sweepPending
  | typeof JOB.purgeEndpoints
  | typeof JOB.expireOrders
  | typeof JOB.purgeEvents
  | typeof JOB.reviewCounter
  | typeof JOB.purgeJobs;

/** How often each repeating job runs, in milliseconds. */
export const REPEAT_EVERY: Record<RepeatingJob, number> = {
  [JOB.sweepPending]: 10_000,
  // Rule 4: push endpoints go 24 h after the order closes; checked every hour
  [JOB.purgeEndpoints]: 60 * 60_000,
  // Rule 11: open orders close at their branch's auto-close time; checked every 5 minutes
  [JOB.expireOrders]: 5 * 60_000,
  // Blueprint §11: order history is kept 24 months; cleaned once a day
  [JOB.purgeEvents]: 24 * 60 * 60_000,
  // Decision 50: a review order goes READY about a minute after it was placed; with no
  // review branches set the run ends at once, without touching the database
  [JOB.reviewCounter]: 5_000,
  [JOB.purgeJobs]: 60 * 60_000,
};

/** The key of a repeating job's one row, which is used again for every run. */
export const repeatingKey = (name: RepeatingJob) => `every-${name}`;

/**
 * Starts the repeating jobs: one row each, due now, so restarting adds nothing. A row that
 * waits longer than its interval (the interval was shortened) is brought forward, and one that
 * an older worker gave up on, not knowing it, starts again.
 */
export async function scheduleRepeatingJobs(
  db: Database,
  every: Record<RepeatingJob, number> = REPEAT_EVERY,
) {
  for (const [name, ms] of Object.entries(every) as [RepeatingJob, number][]) {
    await db
      .insert(schema.jobs)
      .values({ key: repeatingKey(name), name })
      .onConflictDoUpdate({
        target: schema.jobs.key,
        set: {
          doneAt: null,
          failedAt: null,
          runAt: sql`least(${schema.jobs.runAt}, now() + make_interval(secs => ${ms / 1000}::float8))`,
        },
      });
  }
}

/**
 * Schedules the commit for one READY tap. The job's key is derived from the order and its
 * window, so a retried request schedules nothing new, while a tap after an undo (a new
 * window) gets its own job.
 */
export async function scheduleReadyCommit(
  db: Database,
  data: CommitReadyData,
  now: Date = new Date(),
) {
  const parsed = commitReadyData.parse(data);
  await addJob(db, {
    key: `commit-ready-${parsed.orderId}-${parsed.pendingUntil}`,
    name: JOB.commitReady,
    data: parsed,
    delayMs: Math.max(0, parsed.pendingUntil - now.getTime()),
  });
}

export const pushAlertData = z.strictObject({
  orderId: z.uuid(),
  kind: z.enum(["ready", "reminder", "correction", "cancelled"]),
  cycle: z.number().int().min(0),
  /** 0 for the first alert of its kind, then 1 … MAX_REALERTS for re-alerts. */
  seq: z.number().int().min(0),
});
export type PushAlertData = z.infer<typeof pushAlertData>;

/**
 * Queues one web push alert. The key names the order, kind, cycle and re-alert number, so
 * queuing it twice (a replayed outbox row, a retried job booking its next) adds nothing.
 * Temporary failures retry the job; already accepted phones are skipped on the retry.
 */
export async function schedulePushAlert(db: Database, data: PushAlertData, delayMs: number) {
  const parsed = pushAlertData.parse(data);
  await addJob(db, {
    key: `push-${parsed.kind}-${parsed.orderId}-${parsed.cycle}-${parsed.seq}`,
    name: JOB.pushAlert,
    data: parsed,
    delayMs: delayMs,
  });
}

export const pushCardData = z.strictObject({
  orderId: z.uuid(),
  seq: z.number().int().min(0).max(2_147_483_647),
  end: z.boolean(),
});
export type PushCardData = z.infer<typeof pushCardData>;

/**
 * Queues one order card push. The key names the order, the event and update or end, so a
 * replayed outbox row adds nothing; already accepted cards are skipped on a retry.
 */
export async function schedulePushCard(db: Database, data: PushCardData, delayMs: number) {
  const parsed = pushCardData.parse(data);
  await addJob(db, {
    key: `push-card-${parsed.orderId}-${parsed.seq}-${parsed.end ? "end" : "update"}`,
    name: JOB.pushCard,
    data: parsed,
    delayMs: delayMs,
  });
}

export const pushVerifyData = z.strictObject({ subscriptionId: z.uuid() });
export type PushVerifyData = z.infer<typeof pushVerifyData>;

/**
 * Queues the verification push of a subscription: once when it is new, and again (at most
 * once per 10 minutes) when a phone renews one that is still unverified.
 */
export async function schedulePushVerify(
  db: Database,
  data: PushVerifyData,
  options: { again?: boolean } = {},
) {
  const parsed = pushVerifyData.parse(data);
  const window = Math.floor(Date.now() / 600_000);
  await addJob(db, {
    key: options.again
      ? `push-verify-${parsed.subscriptionId}-${window}`
      : `push-verify-${parsed.subscriptionId}`,
    name: JOB.pushVerify,
    data: parsed,
  });
}
