// The repeating jobs (sweep, expiry, purges) through real BullMQ: each run leaves nothing
// behind in Redis. The sweep runs every 10 seconds, so kept runs filled staging's Redis
// (131,000 jobs in two weeks) until it ran out of memory.
import type { Database } from "@ordorago/db";
import { QueueEvents, type Queue, type Worker } from "bullmq";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createOrdersWorker } from "../src/jobs.ts";
import { silentLogger } from "../src/log.ts";
import { JOB, ORDERS_QUEUE, createOrdersQueue, scheduleRepeatingJobs } from "../src/queue.ts";
import { openDb, openRedis, waitFor } from "./helpers.ts";

let db: Database;
let closeDb: () => Promise<void>;
let redis: Redis;
let prefix: string;
let queue: Queue;
let events: QueueEvents;
let worker: Worker;

beforeAll(() => {
  ({ db, close: closeDb } = openDb());
  ({ redis, prefix } = openRedis());
  queue = createOrdersQueue(redis, prefix);
  events = new QueueEvents(ORDERS_QUEUE, { connection: redis.duplicate(), prefix });
});

afterAll(async () => {
  await worker.close();
  await events.close();
  await queue.obliterate({ force: true });
  await queue.close();
  redis.disconnect();
  await closeDb();
});

describe("repeating jobs", () => {
  it("schedules the sweep, expiry, both purges and the review counter", async () => {
    await scheduleRepeatingJobs(queue);
    const ids = (await queue.getJobSchedulers()).map((s) => s.key).sort();
    expect(ids).toEqual(
      [
        JOB.expireOrders,
        JOB.purgeEndpoints,
        JOB.purgeEvents,
        JOB.reviewCounter,
        JOB.sweepPending,
      ].sort(),
    );
  });

  it("keeps no finished run in Redis", async () => {
    await events.waitUntilReady();
    let finished = 0;
    events.on("completed", () => (finished += 1));
    // Every job every 200 ms instead of its real interval: the same templates, run faster
    await scheduleRepeatingJobs(queue, {
      [JOB.sweepPending]: 200,
      [JOB.purgeEndpoints]: 200,
      [JOB.expireOrders]: 200,
      [JOB.purgeEvents]: 200,
      [JOB.reviewCounter]: 200,
    });
    worker = createOrdersWorker(db, redis, { log: silentLogger, prefix });

    expect(await waitFor(async () => finished >= 8)).toBe(true);
    const counts = await queue.getJobCounts("completed", "failed");
    expect(counts).toEqual({ completed: 0, failed: 0 });
  });
});
