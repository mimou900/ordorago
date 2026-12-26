// One turn of the worker, for a host that has no process running all the time: Supabase calls
// an Edge Function when something is due (apps/functions). It does what the worker process
// does in its loops, until nothing is due any more. Turns may overlap: every row and job is
// taken with a lock, so two turns never do the same work.
import type { Database } from "@ordorago/db";
import { createJobRunner, type OrdersWorkerOptions } from "./jobs.ts";
import { claimJobs } from "./job-store.ts";
import { describeError } from "./log.ts";
import { Backoff, processNextOutboxRow, type Dispatch } from "./outbox.ts";
import { URGENT_JOBS } from "./queue.ts";

export interface TurnOptions extends Omit<OrdersWorkerOptions, "pollMs" | "concurrency"> {
  dispatch: Dispatch;
  /** No new work is taken after this long: the host stops a function that runs for too long. */
  maxMs?: number;
}

/** Jobs taken at once: enough for a rush, few enough for the database's connections. */
const BATCH = 8;
const MAX_MS = 60_000;

export type Turn = () => Promise<{ outbox: number; jobs: number }>;

export function createTurn(db: Database, options: TurnOptions): Turn {
  const run = createJobRunner(db, options);
  const backoff = new Backoff();
  const lock = options.lockMs ? { lockMs: options.lockMs } : {};

  return async function turn() {
    const end = Date.now() + (options.maxMs ?? MAX_MS);
    const done = { outbox: 0, jobs: 0 };

    async function drainOutbox() {
      while (Date.now() < end) {
        const result = await processNextOutboxRow(db, options.dispatch, backoff, options.log);
        if (result === "none") return;
        if (result === "processed") done.outbox += 1;
      }
    }
    async function runJobs(filter: Parameters<typeof claimJobs>[2]) {
      const jobs = await claimJobs(db, BATCH, { ...lock, ...filter });
      await Promise.all(
        jobs.map((job) =>
          // A result that could not be saved leaves the job locked; it is taken again later
          run(job).catch((error: unknown) =>
            options.log.error("job result not saved", {
              job: job.name,
              jobId: job.key,
              error: describeError(error),
            }),
          ),
        ),
      );
      done.jobs += jobs.length;
      return jobs.length;
    }

    // READY first, then what it wrote for open pages, then the alerts that queued
    while (Date.now() < end) {
      const urgent = await runJobs({ only: URGENT_JOBS });
      await drainOutbox();
      const others = await runJobs({ except: URGENT_JOBS });
      if (urgent + others === 0) break;
    }
    return done;
  };
}
