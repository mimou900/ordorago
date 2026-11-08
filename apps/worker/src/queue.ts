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
