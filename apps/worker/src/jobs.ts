// The BullMQ worker for the "orders" queue: READY commits, the pending sweep, web push
// re-alerts, the hourly purge of push endpoints, order expiry and the history clean-up.
import { purgeClosedOrderEndpoints, purgeExpiredOrderEvents, type Database } from "@ordorago/db";
import { DelayedError, Worker, type ConnectionOptions, type Job } from "bullmq";
import { runCommitReady, sweepPendingReady } from "./commit-ready.ts";
import { expireDueOrders } from "./expire.ts";
import { describeError, type Logger } from "./log.ts";
import { advanceReviewOrders } from "./review-counter.ts";
import type { PushJobs } from "./push.ts";
import {
  JOB,
  ORDERS_QUEUE,
  commitReadyData,
  pushAlertData,
  pushCardData,
  pushVerifyData,
} from "./queue.ts";

export function createOrdersWorker(
  db: Database,
  connection: ConnectionOptions,
  options: {
    log: Logger;
    prefix?: string;
    now?: () => Date;
    push?: PushJobs | null;
    /** The App Store review counter's branches (decision 51); none by default. */
    reviewBranchIds?: readonly string[];
  },
) {
  const now = options.now ?? (() => new Date());

  async function process(job: Job, token?: string) {
    if (job.name === JOB.commitReady) {
      const data = commitReadyData.parse(job.data);
      const outcome = await runCommitReady(db, data, now());
      if (outcome.result === "too_early") {
        // Ran before the window ended (clock skew): put it back until then, without
        // counting it as a failed attempt.
        await job.moveToDelayed(outcome.retryAt, token);
        throw new DelayedError();
      }
      options.log.info("commit-ready", {
        orderId: data.orderId,
        result: outcome.result,
        ...(outcome.result === "skipped" ? { reason: outcome.reason } : {}),
      });
      return outcome.result;
    }
    if (job.name === JOB.sweepPending) {
      const committed = await sweepPendingReady(db, now());
      if (committed > 0) options.log.warn("sweep committed lost READY jobs", { committed });
      return committed;
    }
    if (job.name === JOB.pushAlert) {
      const data = pushAlertData.parse(job.data);
      // Without push settings there is nothing to send; the job just ends
      if (!options.push) return "push_off";
      const outcome = await options.push.run(data);
      return outcome.result;
    }
    if (job.name === JOB.pushCard) {
      const data = pushCardData.parse(job.data);
      if (!options.push) return "push_off";
      return (await options.push.card(data)).result;
    }
    if (job.name === JOB.pushVerify) {
      const data = pushVerifyData.parse(job.data);
      if (!options.push) return "push_off";
      return options.push.verify(data.subscriptionId);
    }
    if (job.name === JOB.purgeEndpoints) {
      const deleted = await purgeClosedOrderEndpoints(db);
      if (deleted > 0) options.log.info("purged push endpoints", { deleted });
      return deleted;
    }
    if (job.name === JOB.expireOrders) {
      const expired = await expireDueOrders(db, now());
      if (expired > 0) options.log.info("expired open orders", { expired });
      return expired;
    }
    if (job.name === JOB.purgeEvents) {
      const purged = await purgeExpiredOrderEvents(db);
      options.log.info("purged old order history", { ...purged });
      return purged;
    }
    if (job.name === JOB.reviewCounter) {
      const run = await advanceReviewOrders(db, options.reviewBranchIds ?? [], now());
      if (run.requested + run.committed > 0) options.log.info("review counter", { ...run });
      return run;
    }
    throw new Error(`unknown job ${job.name}`);
  }

  const worker = new Worker(ORDERS_QUEUE, process, {
    connection,
    concurrency: 16,
    ...(options.prefix ? { prefix: options.prefix } : {}),
  });
  worker.on("failed", (job, error) => {
    options.log.error("job failed", {
      job: job?.name,
      jobId: job?.id,
      attempts: job?.attemptsMade,
      error: describeError(error),
    });
  });
  return worker;
}
