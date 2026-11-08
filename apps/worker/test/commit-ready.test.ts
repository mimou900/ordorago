// The READY commit through real BullMQ and Postgres: the 3-second window is shortened only
// by tapping "in the past", never by changing the rule.
import { applyOrderTransition, type Database } from "@ordorago/db";
import { READY_UNDO_WINDOW_MS, cancel, requestReady, undoReady } from "@ordorago/shared/orders";
import { QueueEvents, type Queue, type Worker } from "bullmq";
import type { Redis } from "ioredis";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { runCommitReady, sweepPendingReady } from "../src/commit-ready.ts";
import { createOrdersWorker } from "../src/jobs.ts";
import { silentLogger } from "../src/log.ts";
import { ORDERS_QUEUE, createOrdersQueue, scheduleReadyCommit } from "../src/queue.ts";
import {
  eventsFor,
  newOrder,
  only,
  openDb,
  openRedis,
  orderRow,
  outboxFor,
  sleep,
  staff,
  waitFor,
} from "./helpers.ts";

let db: Database;
let closeDb: () => Promise<void>;
let redis: Redis;
let prefix: string;
let queue: Queue;
let events: QueueEvents;
const workers: Worker[] = [];

beforeAll(() => {
  ({ db, close: closeDb } = openDb());
  ({ redis, prefix } = openRedis());
  queue = createOrdersQueue(redis, prefix);
  events = new QueueEvents(ORDERS_QUEUE, { connection: redis.duplicate(), prefix });
});

afterEach(async () => {
  await Promise.all(workers.splice(0).map((w) => w.close()));
});

afterAll(async () => {
  await events.close();
  await queue.obliterate({ force: true });
  await queue.close();
  redis.disconnect();
  await closeDb();
});

function startWorker() {
  const worker = createOrdersWorker(db, redis, { log: silentLogger, prefix });
  workers.push(worker);
  return worker;
}

/** Taps READY so that the 3-second window ends `msLeft` from now; returns its end. */
async function tapReady(orderId: string, msLeft: number) {
  const tappedAt = new Date(Date.now() - READY_UNDO_WINDOW_MS + msLeft);
  const result = await applyOrderTransition(db, orderId, (s) => requestReady(s, tappedAt, staff));
  if (!result.ok) throw new Error(result.error.code);
  return only(result.value.state.readyPendingUntil ?? undefined, "a pending READY").getTime();
}

const isReady = (id: string) => async () => (await orderRow(db, id)).status === "READY";

describe("READY commit job", () => {
  it("commits when the window ends: READY, one 'ready' event and one outbox row", async () => {
    startWorker();
    const order = await newOrder(db);
    const pendingUntil = await tapReady(order.id, 400);
    await scheduleReadyCommit(queue, { orderId: order.id, pendingUntil });

    expect(await waitFor(isReady(order.id))).toBe(true);
    const row = await orderRow(db, order.id);
    expect(row.readyAt?.getTime()).toBeGreaterThanOrEqual(pendingUntil);
    expect(row.readyPendingUntil).toBeNull();
    expect(row.readyCycle).toBe(1);
    expect((await eventsFor(db, order.id)).filter((e) => e.type === "ready")).toHaveLength(1);
    expect((await outboxFor(db, order.id)).map((o) => o.kind)).toEqual(["order.ready"]);
  });

  it("never commits before the window ends", async () => {
    startWorker();
    const order = await newOrder(db);
    const pendingUntil = await tapReady(order.id, 1_500);
    await scheduleReadyCommit(queue, { orderId: order.id, pendingUntil });
    await sleep(900);
    expect((await orderRow(db, order.id)).status).toBe("WAITING");
    expect(await waitFor(isReady(order.id))).toBe(true);
  });

  it("does nothing after an undo inside the window", async () => {
    startWorker();
    const order = await newOrder(db);
    const pendingUntil = await tapReady(order.id, 400);
    await scheduleReadyCommit(queue, { orderId: order.id, pendingUntil });
    const undone = await applyOrderTransition(db, order.id, (s) => undoReady(s, new Date(), staff));
    expect(undone.ok).toBe(true);

    const job = only(await queue.getJob(`commit-ready-${order.id}-${pendingUntil}`), "the job");
    expect(await job.waitUntilFinished(events)).toBe("skipped");
    expect((await orderRow(db, order.id)).status).toBe("WAITING");
    expect(await outboxFor(db, order.id)).toEqual([]);
  });

  it("survives a worker restart during the window: the delayed job waits in Redis", async () => {
    const first = startWorker();
    const order = await newOrder(db);
    const pendingUntil = await tapReady(order.id, 600);
    await scheduleReadyCommit(queue, { orderId: order.id, pendingUntil });
    await first.close();
    await sleep(800); // the window ends while no worker is running
    expect((await orderRow(db, order.id)).status).toBe("WAITING");

    startWorker();
    expect(await waitFor(isReady(order.id))).toBe(true);
    expect((await eventsFor(db, order.id)).filter((e) => e.type === "ready")).toHaveLength(1);
  });

  it("schedules one job per window: a retried request adds nothing", async () => {
    const order = await newOrder(db);
    const pendingUntil = await tapReady(order.id, 2_000);
    await scheduleReadyCommit(queue, { orderId: order.id, pendingUntil });
    await scheduleReadyCommit(queue, { orderId: order.id, pendingUntil });
    const delayed = await queue.getDelayed();
    expect(delayed.filter((j) => j.data.orderId === order.id)).toHaveLength(1);
  });

  it("a replayed job commits once, so the customer is alerted once", async () => {
    const order = await newOrder(db);
    const pendingUntil = await tapReady(order.id, 0);
    const data = { orderId: order.id, pendingUntil };
    expect(await runCommitReady(db, data)).toEqual({ result: "committed" });
    expect(await runCommitReady(db, data)).toEqual({ result: "skipped", reason: "not_pending" });
    expect(await outboxFor(db, order.id)).toHaveLength(1);
  });

  it("two workers running the same commit at once: one READY, one outbox row", async () => {
    const order = await newOrder(db);
    const pendingUntil = await tapReady(order.id, 0);
    const data = { orderId: order.id, pendingUntil };
    const results = await Promise.all([runCommitReady(db, data), runCommitReady(db, data)]);
    expect(results.map((r) => r.result).sort()).toEqual(["committed", "skipped"]);
    expect(await outboxFor(db, order.id)).toHaveLength(1);
  });

  it("a job that runs early (clock skew) is put back until the window ends", async () => {
    const order = await newOrder(db);
    const pendingUntil = await tapReady(order.id, 1_000);
    expect(await runCommitReady(db, { orderId: order.id, pendingUntil })).toEqual({
      result: "too_early",
      retryAt: pendingUntil,
    });

    startWorker();
    // Added with no delay, as a skewed clock would: the worker re-delays it
    await queue.add(
      "commit-ready",
      { orderId: order.id, pendingUntil },
      { jobId: `early-${order.id}` },
    );
    await sleep(500);
    expect((await orderRow(db, order.id)).status).toBe("WAITING");
    expect(await waitFor(isReady(order.id))).toBe(true);
  });

  it("after undo and READY again, the old window's job stops and the new one commits", async () => {
    const order = await newOrder(db);
    const oldWindow = await tapReady(order.id, 0);
    await applyOrderTransition(db, order.id, (s) => undoReady(s, new Date(oldWindow - 1), staff));
    const newWindow = await tapReady(order.id, 1_000);
    expect(await runCommitReady(db, { orderId: order.id, pendingUntil: oldWindow })).toEqual({
      result: "skipped",
      reason: "not_pending",
    });
    expect((await orderRow(db, order.id)).readyPendingUntil?.getTime()).toBe(newWindow);
    expect(
      await runCommitReady(db, { orderId: order.id, pendingUntil: newWindow }, new Date(newWindow)),
    ).toEqual({ result: "committed" });
  });

  it("does not resurrect a cancelled order", async () => {
    const order = await newOrder(db);
    const pendingUntil = await tapReady(order.id, 0);
    await applyOrderTransition(db, order.id, (s) =>
      cancel(s, new Date(), staff, { confirmed: true, reason: "out_of_stock" }),
    );
    expect(await runCommitReady(db, { orderId: order.id, pendingUntil })).toEqual({
      result: "skipped",
      reason: "not_pending",
    });
    expect((await orderRow(db, order.id)).status).toBe("CANCELLED");
  });

  it("skips an order that no longer exists", async () => {
    const outcome = await runCommitReady(db, {
      orderId: "00000000-0000-4000-8000-000000000000",
      pendingUntil: Date.now(),
    });
    expect(outcome).toEqual({ result: "skipped", reason: "order_not_found" });
  });

  it("refuses malformed job data from Redis", async () => {
    await expect(
      scheduleReadyCommit(queue, { orderId: "not-a-uuid", pendingUntil: Date.now() }),
    ).rejects.toThrow();
  });
});

describe("pending sweep", () => {
  it("commits a pending READY whose job was lost, once the grace period has passed", async () => {
    const order = await newOrder(db);
    await tapReady(order.id, -6_000); // window ended 6 s ago, and no job exists
    expect(await sweepPendingReady(db, new Date(), 5_000)).toBeGreaterThanOrEqual(1);
    expect((await orderRow(db, order.id)).status).toBe("READY");
    expect(await outboxFor(db, order.id)).toHaveLength(1);
  });

  it("leaves windows that are still open, or only just ended, to their job", async () => {
    const open = await newOrder(db);
    await tapReady(open.id, 2_000);
    const justEnded = await newOrder(db);
    await tapReady(justEnded.id, -1_000);
    await sweepPendingReady(db, new Date(), 5_000);
    expect((await orderRow(db, open.id)).status).toBe("WAITING");
    expect((await orderRow(db, justEnded.id)).status).toBe("WAITING");
  });

  it("two workers sweeping at once commit each lost READY exactly once", async () => {
    const { db: db2, close: close2 } = openDb();
    try {
      const orders = await Promise.all(Array.from({ length: 10 }, () => newOrder(db)));
      for (const o of orders) await tapReady(o.id, -6_000);
      await Promise.all([sweepPendingReady(db), sweepPendingReady(db2)]);
      for (const o of orders) {
        expect((await orderRow(db, o.id)).status).toBe("READY");
        expect(await outboxFor(db, o.id)).toHaveLength(1);
      }
    } finally {
      await close2();
    }
  });

  it("runs as a job on the queue", async () => {
    startWorker();
    const order = await newOrder(db);
    await tapReady(order.id, -6_000);
    await queue.add("sweep-pending", {});
    expect(await waitFor(isReady(order.id))).toBe(true);
  });
});
