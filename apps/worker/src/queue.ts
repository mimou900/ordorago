// The "orders" queue: names, job data and how jobs are added. The API imports
// `scheduleReadyCommit` from here (Task 11) when staff tap READY.
import { Queue, type ConnectionOptions } from "bullmq";
import { z } from "zod";

export const ORDERS_QUEUE = "orders";

export const JOB = {
  /** Commits a READY tap when its 3-second window ends (Blueprint §6). */
  commitReady: "commit-ready",
  /** Safety net: commits pending READYs whose job was lost (Redis restored without it). */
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
} as const;

/** Job data comes back from Redis, so it is checked before use. */
export const commitReadyData = z.strictObject({
  orderId: z.uuid(),
  /** The order's `ready_pending_until` when the job was scheduled, as epoch milliseconds. */
  pendingUntil: z.number().int().positive(),
});
export type CommitReadyData = z.infer<typeof commitReadyData>;

export function createOrdersQueue(connection: ConnectionOptions, prefix?: string) {
  return new Queue(ORDERS_QUEUE, { connection, ...(prefix ? { prefix } : {}) });
}

/** The queue type, so callers need no direct BullMQ dependency. */
export type OrdersQueue = ReturnType<typeof createOrdersQueue>;

type RepeatingJob =
  | typeof JOB.sweepPending
  | typeof JOB.purgeEndpoints
  | typeof JOB.expireOrders
  | typeof JOB.purgeEvents
  | typeof JOB.reviewCounter;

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
};

/**
 * Starts (or updates) the repeating jobs. A finished run is deleted at once and only the
 * last 50 failures of each are kept: the sweep runs 8,640 times a day, and kept runs once
 * filled staging's Redis until it ran out of memory.
 */
export async function scheduleRepeatingJobs(
  queue: OrdersQueue,
  every: Record<RepeatingJob, number> = REPEAT_EVERY,
) {
  for (const [name, ms] of Object.entries(every)) {
    await queue.upsertJobScheduler(
      name,
      { every: ms },
      { name, opts: { removeOnComplete: true, removeOnFail: { count: 50 } } },
    );
  }
}

/**
 * Schedules the commit for one READY tap. The job id is derived from the order and its
 * window, so a retried request schedules nothing new, while a tap after an undo (a new
 * window) gets its own job.
 */
export async function scheduleReadyCommit(
  queue: OrdersQueue,
  data: CommitReadyData,
  now: Date = new Date(),
) {
  const parsed = commitReadyData.parse(data);
  await queue.add(JOB.commitReady, parsed, {
    jobId: `commit-ready-${parsed.orderId}-${parsed.pendingUntil}`,
    delay: Math.max(0, parsed.pendingUntil - now.getTime()),
    attempts: 8,
    backoff: { type: "exponential", delay: 500 },
    removeOnComplete: { age: 24 * 3600 },
    removeOnFail: { age: 7 * 24 * 3600 },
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
 * Queues one web push alert. The id names the order, kind, cycle and re-alert number, so
 * queuing it twice (a replayed outbox row, a retried job booking its next) adds nothing.
 * Temporary failures retry the job; already accepted phones are skipped on the retry.
 */
export async function schedulePushAlert(queue: OrdersQueue, data: PushAlertData, delayMs: number) {
  const parsed = pushAlertData.parse(data);
  await queue.add(JOB.pushAlert, parsed, {
    jobId: `push-${parsed.kind}-${parsed.orderId}-${parsed.cycle}-${parsed.seq}`,
    delay: delayMs,
    attempts: 3,
    backoff: { type: "exponential", delay: 2_000 },
    removeOnComplete: { age: 24 * 3600 },
    removeOnFail: { age: 7 * 24 * 3600 },
  });
}

export const pushCardData = z.strictObject({
  orderId: z.uuid(),
  seq: z.number().int().min(0).max(2_147_483_647),
  end: z.boolean(),
});
export type PushCardData = z.infer<typeof pushCardData>;

/**
 * Queues one order card push. The id names the order, the event and update or end, so a
 * replayed outbox row adds nothing; already accepted cards are skipped on a retry.
 */
export async function schedulePushCard(queue: OrdersQueue, data: PushCardData, delayMs: number) {
  const parsed = pushCardData.parse(data);
  await queue.add(JOB.pushCard, parsed, {
    jobId: `push-card-${parsed.orderId}-${parsed.seq}-${parsed.end ? "end" : "update"}`,
    delay: delayMs,
    attempts: 3,
    backoff: { type: "exponential", delay: 2_000 },
    removeOnComplete: { age: 24 * 3600 },
    removeOnFail: { age: 7 * 24 * 3600 },
  });
}

export const pushVerifyData = z.strictObject({ subscriptionId: z.uuid() });
export type PushVerifyData = z.infer<typeof pushVerifyData>;

/**
 * Queues the verification push of a subscription: once when it is new, and again (at most
 * once per 10 minutes) when a phone renews one that is still unverified.
 */
export async function schedulePushVerify(
  queue: OrdersQueue,
  data: PushVerifyData,
  options: { again?: boolean } = {},
) {
  const parsed = pushVerifyData.parse(data);
  const window = Math.floor(Date.now() / 600_000);
  await queue.add(JOB.pushVerify, parsed, {
    jobId: options.again
      ? `push-verify-${parsed.subscriptionId}-${window}`
      : `push-verify-${parsed.subscriptionId}`,
    attempts: 3,
    backoff: { type: "exponential", delay: 2_000 },
    removeOnComplete: { age: 24 * 3600 },
    removeOnFail: { age: 7 * 24 * 3600 },
  });
}
