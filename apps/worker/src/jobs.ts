// Runs the jobs in the `jobs` table: READY commits, the pending sweep, web push
// re-alerts, the hourly purge of push endpoints, order expiry and the history clean-up.
import {
  purgeClosedOrderEndpoints,
  purgeExpiredHelpers,
  purgeExpiredOrderEvents,
  type Database,
} from "@ordorago/db";
import { ZodError } from "zod";
import { runCommitReady, sweepPendingReady } from "./commit-ready.ts";
import { expireDueOrders } from "./expire.ts";
import {
  LOCK_MS,
  claimJobs,
  extendJob,
  failJob,
  finishJob,
  purgeOldJobs,
  returnJob,
  type ClaimedJob,
} from "./job-store.ts";
import { describeError, type Logger } from "./log.ts";
import { advanceReviewOrders } from "./review-counter.ts";
import type { PushJobs } from "./push.ts";
import {
  JOB,
  REPEAT_EVERY,
  RETRY,
  URGENT_JOBS,
  commitReadyData,
  pushAlertData,
  pushCardData,
  pushVerifyData,
  repeatingKey,
  type RepeatingJob,
} from "./queue.ts";

/** A commit put back for its window waits at least this long, so skewed clocks never spin. */
const MIN_WAIT_MS = 50;

/** The handler asks for the same job again later; not a failure. */
class RunLater extends Error {
  readonly delayMs: number;
  constructor(delayMs: number) {
    super("run later");
    this.delayMs = delayMs;
  }
}

export interface OrdersWorkerOptions {
  log: Logger;
  now?: () => Date;
  push?: PushJobs | null;
  /** The App Store review counter's branches (decision 51); none by default. */
  reviewBranchIds?: readonly string[];
  /** How often the list is checked; a READY commits at most this late. */
  pollMs?: number;
  /** Jobs running at once, next to the 4 places kept for READY commits and their sweep. */
  concurrency?: number;
  /** How long a job is held without a renewal; tests shorten it. */
  lockMs?: number;
  /** The repeating jobs' intervals; tests shorten them. */
  every?: Record<RepeatingJob, number>;
}

const URGENT_CONCURRENCY = 4;

/** What went wrong, without the values: a database error lists them after its first line. */
const reasonFor = (error: unknown) =>
  error instanceof ZodError
    ? "invalid job data"
    : (describeError(error).split("\n")[0] ?? "").slice(0, 200);

const retryOf = (name: string) =>
  RETRY[name as keyof typeof RETRY] ?? { attempts: 1, backoffMs: 0 };

/** Runs one claimed job and records how it ended. */
export function createJobRunner(db: Database, options: OrdersWorkerOptions) {
  const now = options.now ?? (() => new Date());
  const every = options.every ?? REPEAT_EVERY;
  const lockMs = options.lockMs ?? LOCK_MS;
  const intervals = new Map(
    (Object.entries(every) as [RepeatingJob, number][]).map(([name, ms]) => [
      repeatingKey(name),
      ms,
    ]),
  );

  async function handle(job: ClaimedJob) {
    if (job.name === JOB.commitReady) {
      const data = commitReadyData.parse(job.data);
      const outcome = await runCommitReady(db, data, now());
      if (outcome.result === "too_early") {
        // Ran before the window ended (clock skew): put it back until then, without
        // calling it a failure.
        throw new RunLater(Math.max(MIN_WAIT_MS, outcome.retryAt - now().getTime()));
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
    if (job.name === JOB.purgeJobs) {
      const deleted = (await purgeOldJobs(db)) + (await purgeExpiredHelpers(db));
      if (deleted > 0) options.log.info("purged old jobs, limits and tickets", { deleted });
      return deleted;
    }
    throw new Error(`unknown job ${job.name}`);
  }

  /** What to do after a failure: again later, or give up. */
  async function failed(job: ClaimedJob, error: unknown) {
    const interval = intervals.get(job.key);
    const retry = retryOf(job.name);
    options.log.error("job failed", {
      job: job.name,
      jobId: job.key,
      attempts: job.attempts,
      error: describeError(error),
    });
    const reason = reasonFor(error);
    if (interval !== undefined) await returnJob(db, job, interval, reason);
    else if (job.attempts >= retry.attempts) await failJob(db, job, reason);
    else await returnJob(db, job, retry.backoffMs * 2 ** (job.attempts - 1), reason);
  }

  return async function run(job: ClaimedJob) {
    const interval = intervals.get(job.key);
    if (interval === undefined && job.attempts > retryOf(job.name).attempts) {
      // Every earlier try ended without a result, so the work itself may stop the worker
      options.log.error("job given up", { job: job.name, jobId: job.key, attempts: job.attempts });
      return failJob(db, job, "never finished");
    }
    // Long work (many phones, a slow push service) keeps its job
    const renew = setInterval(() => {
      extendJob(db, job, lockMs).catch((error: unknown) =>
        options.log.warn("job lock not renewed", { job: job.name, error: describeError(error) }),
      );
    }, lockMs / 3);
    let problem: { error: unknown } | null = null;
    try {
      await handle(job);
    } catch (error) {
      problem = { error };
    } finally {
      // Before the result is saved: a late renewal must not touch a job that was given back
      clearInterval(renew);
    }
    if (problem?.error instanceof RunLater) await returnJob(db, job, problem.error.delayMs);
    else if (problem) await failed(job, problem.error);
    else if (interval === undefined) await finishJob(db, job);
    else await returnJob(db, job, interval);
  };
}

export type OrdersWorker = ReturnType<typeof createOrdersWorker>;

/** Checks the list every `pollMs` and runs what is due, until `close`. */
export function createOrdersWorker(db: Database, options: OrdersWorkerOptions) {
  const run = createJobRunner(db, options);
  const pollMs = options.pollMs ?? 250;
  const active = new Set<Promise<void>>();
  const wakes = new Set<() => void>();
  let running = true;

  /** Runs up to `places` jobs of one kind at once, whatever the other lane is doing. */
  async function lane(
    places: number,
    filter: { only?: readonly string[]; except?: readonly string[] },
  ) {
    let busy = 0;
    while (running) {
      const free = places - busy;
      let claimed: ClaimedJob[] = [];
      try {
        if (free > 0)
          claimed = await claimJobs(db, free, {
            ...filter,
            ...(options.lockMs ? { lockMs: options.lockMs } : {}),
          });
      } catch (error) {
        options.log.error("job list error", { error: describeError(error) });
      }
      let wake: () => void = () => {};
      const waiting = new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, pollMs);
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      wakes.add(wake);
      // Every place was filled, so more may be due: look again as soon as one is free
      const more = free > 0 && claimed.length === free;
      for (const job of claimed) {
        busy += 1;
        // A result that could not be saved leaves the job locked; it is taken again later
        const task: Promise<void> = run(job)
          .catch((error: unknown) =>
            options.log.error("job result not saved", {
              job: job.name,
              jobId: job.key,
              error: describeError(error),
            }),
          )
          .finally(() => {
            busy -= 1;
            active.delete(task);
            if (more) wake();
          });
        active.add(task);
      }
      if (running) await waiting;
      wakes.delete(wake);
      wake();
    }
  }

  const lanes = Promise.all([
    lane(URGENT_CONCURRENCY, { only: URGENT_JOBS }),
    lane(options.concurrency ?? 16, { except: URGENT_JOBS }),
  ]);

  return {
    /** Stops taking jobs and waits for those that are running. */
    async close() {
      running = false;
      for (const wake of wakes) wake();
      await lanes;
      await Promise.all(active);
    },
  };
}
