// The to-do list itself, on real Postgres: taken once, kept through a crash, tried again,
// given up on, and cleaned.
import { applyOrderTransition, eq, schema, sql, type Database } from "@ordorago/db";
import { READY_UNDO_WINDOW_MS, requestReady } from "@ordorago/shared/orders";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  addJob,
  claimJobs,
  extendJob,
  failJob,
  finishJob,
  purgeOldJobs,
  returnJob,
} from "../src/job-store.ts";
import { createOrdersWorker, type OrdersWorker } from "../src/jobs.ts";
import { silentLogger, type Logger } from "../src/log.ts";
import { PushRetryLater, type PushJobs } from "../src/push.ts";
import { JOB, schedulePushAlert, scheduleReadyCommit } from "../src/queue.ts";
import {
  clearJobs,
  jobRow,
  newOrder,
  only,
  openDb,
  orderRow,
  sleep,
  staff,
  waitFor,
} from "./helpers.ts";

let db: Database;
let closeDb: () => Promise<void>;
const workers: OrdersWorker[] = [];

beforeAll(() => {
  ({ db, close: closeDb } = openDb());
});
beforeEach(() => clearJobs(db));
afterEach(async () => {
  await Promise.all(workers.splice(0).map((w) => w.close()));
});
afterAll(() => closeDb());

function startWorker(options: Partial<Parameters<typeof createOrdersWorker>[1]> = {}) {
  const worker = createOrdersWorker(db, { log: silentLogger, pollMs: 25, ...options });
  workers.push(worker);
  return worker;
}
const add = (key: string, delayMs = 0) => addJob(db, { key, name: "test", data: {}, delayMs });
const makeDue = (key: string) =>
  db
    .update(schema.jobs)
    .set({ runAt: sql`now() - interval '1 second'` })
    .where(eq(schema.jobs.key, key));

describe("the job list", () => {
  it("the same key twice is one job, and the first one stays as it was", async () => {
    await addJob(db, { key: "a", name: "test", data: { n: 1 } });
    await addJob(db, { key: "a", name: "test", data: { n: 2 } });
    const rows = await db.select().from(schema.jobs);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.data).toEqual({ n: 1 });
  });

  it("a done job's key still counts, so a replay never runs it again", async () => {
    await add("a");
    await finishJob(db, only((await claimJobs(db, 1))[0], "the job"));
    await add("a");
    expect(await claimJobs(db, 10)).toEqual([]);
  });

  it("gives due jobs only, oldest first, up to the limit", async () => {
    await add("later", 60_000);
    await add("first");
    await add("second");
    await add("third");
    expect((await claimJobs(db, 2)).map((j) => j.key)).toEqual(["first", "second"]);
    expect((await claimJobs(db, 10)).map((j) => j.key)).toEqual(["third"]);
  });

  it("workers taking jobs at the same moment never share one", async () => {
    const { db: db2, close } = openDb();
    try {
      for (let i = 0; i < 60; i += 1) await add(`j${i}`);
      const taken = await Promise.all(
        Array.from({ length: 12 }, (_, i) => claimJobs(i % 2 ? db : db2, 5)),
      );
      for (const batch of taken) expect(batch.length).toBeLessThanOrEqual(5);
      const keys = taken.flat().map((j) => j.key);
      expect(new Set(keys).size).toBe(keys.length);
      const rest = await claimJobs(db, 100);
      expect(new Set([...keys, ...rest.map((j) => j.key)]).size).toBe(60);
    } finally {
      await close();
    }
  });

  it("a job left behind by a crash is taken again once its lock runs out", async () => {
    await add("a");
    await claimJobs(db, 1, { lockMs: 200 });
    expect(await claimJobs(db, 1)).toEqual([]);
    await sleep(300);
    expect((await claimJobs(db, 1))[0]).toMatchObject({ key: "a", attempts: 2 });
  });

  it("renewing the lock keeps the job", async () => {
    await add("a");
    const job = only((await claimJobs(db, 1, { lockMs: 200 }))[0], "the job");
    await extendJob(db, job, 5_000);
    await sleep(300);
    expect(await claimJobs(db, 1)).toEqual([]);
  });

  it("a late renewal never hides a job that was given back", async () => {
    await add("a");
    const job = only((await claimJobs(db, 1))[0], "the job");
    await returnJob(db, job, 0);
    await extendJob(db, job, 60_000);
    expect(await claimJobs(db, 1)).toHaveLength(1);
  });

  it("a worker that lost its job can no longer finish, return or fail it", async () => {
    await add("a");
    const lost = only((await claimJobs(db, 1, { lockMs: 1 }))[0], "the job");
    await sleep(20);
    await claimJobs(db, 1);
    await finishJob(db, lost);
    await returnJob(db, lost, 0);
    await failJob(db, lost, "x");
    const row = await jobRow(db, "a");
    expect(row).toMatchObject({ attempts: 2, doneAt: null, failedAt: null, error: null });
    expect(row?.lockedUntil).not.toBeNull();
  });

  it("deletes done jobs after 24 hours and failed ones after 7 days, never open ones", async () => {
    const ago = (hours: number) => sql`now() - make_interval(hours => ${hours})`;
    for (const key of ["done-old", "done-new", "failed-old", "failed-new", "open"]) await add(key);
    const set = (key: string, values: object) =>
      db.update(schema.jobs).set(values).where(eq(schema.jobs.key, key));
    await set("done-old", { doneAt: ago(25) });
    await set("done-new", { doneAt: ago(23) });
    await set("failed-old", { failedAt: ago(24 * 7 + 1) });
    await set("failed-new", { failedAt: ago(24 * 6) });
    await set("open", { createdAt: ago(24 * 30), runAt: ago(24 * 30) });
    expect(await purgeOldJobs(db)).toBe(2);
    const left = await db.select({ key: schema.jobs.key }).from(schema.jobs);
    expect(left.map((r) => r.key).sort()).toEqual(["done-new", "failed-new", "open"]);
  });
});

describe("the worker", () => {
  const alertFor = async () => ({
    orderId: (await newOrder(db)).id,
    kind: "ready" as const,
    cycle: 1,
    seq: 0,
  });
  const keyOf = (a: { orderId: string }) => `push-ready-${a.orderId}-1-0`;
  const pushThat = (run: PushJobs["run"]) => ({ run }) as unknown as PushJobs;

  it("tries a failed alert again after 2 and 4 seconds, then gives up", async () => {
    let runs = 0;
    startWorker({
      push: pushThat(async () => {
        runs += 1;
        throw new PushRetryLater(1);
      }),
    });
    const alert = await alertFor();
    await schedulePushAlert(db, alert, 0);
    for (const [n, wait] of [
      [1, 2_000],
      [2, 4_000],
    ] as const) {
      expect(
        await waitFor(async () => {
          const row = await jobRow(db, keyOf(alert));
          return row?.attempts === n && row.lockedUntil === null;
        }),
      ).toBe(true);
      const left = (await jobRow(db, keyOf(alert)))?.runAt.getTime() ?? 0;
      expect(left - Date.now()).toBeGreaterThan(wait - 1_000);
      expect(left - Date.now()).toBeLessThanOrEqual(wait + 500);
      await makeDue(keyOf(alert));
    }
    expect(
      await waitFor(async () => (await jobRow(db, keyOf(alert)))?.failedAt instanceof Date),
    ).toBe(true);
    await makeDue(keyOf(alert));
    await sleep(200);
    expect(runs).toBe(3);
    expect((await jobRow(db, keyOf(alert)))?.error).toBe("1 push(es) to try again");
  });

  it("keeps a long job to itself: work longer than the lock runs once", async () => {
    let runs = 0;
    const push = pushThat(async () => {
      runs += 1;
      await sleep(1_200);
      return { result: "stale" };
    });
    startWorker({ push, lockMs: 300 });
    startWorker({ push, lockMs: 300 });
    const alert = await alertFor();
    await schedulePushAlert(db, alert, 0);
    expect(
      await waitFor(async () => (await jobRow(db, keyOf(alert)))?.doneAt instanceof Date),
    ).toBe(true);
    expect(runs).toBe(1);
  });

  it("a slow alert does not hold up the others", async () => {
    const slow = await alertFor();
    const quick = await alertFor();
    startWorker({
      push: pushThat(async (job) => {
        if (job.orderId === slow.orderId) await sleep(1_500);
        return { result: "stale" };
      }),
    });
    await schedulePushAlert(db, slow, 0);
    await schedulePushAlert(db, quick, 0);
    expect(
      await waitFor(async () => (await jobRow(db, keyOf(quick)))?.doneAt instanceof Date, 1_000),
    ).toBe(true);
    expect((await jobRow(db, keyOf(slow)))?.doneAt).toBeNull();
  });

  it("a READY commits on time while every place for alerts is stuck", async () => {
    let stuck = 0;
    startWorker({
      concurrency: 2,
      push: pushThat(async () => {
        stuck += 1;
        await sleep(3_000);
        return { result: "stale" };
      }),
    });
    for (let i = 0; i < 4; i += 1) await schedulePushAlert(db, await alertFor(), 0);
    expect(await waitFor(async () => stuck === 2)).toBe(true);
    const order = await newOrder(db);
    const tappedAt = new Date(Date.now() - READY_UNDO_WINDOW_MS);
    await applyOrderTransition(db, order.id, (s) => requestReady(s, tappedAt, staff));
    const pendingUntil = tappedAt.getTime() + READY_UNDO_WINDOW_MS;
    await scheduleReadyCommit(db, { orderId: order.id, pendingUntil });
    expect(
      await waitFor(async () => (await orderRow(db, order.id)).status === "READY", 1_000),
    ).toBe(true);
    expect(stuck).toBe(2);
  });

  it("a rush is worked off without waiting for the next look", async () => {
    let runs = 0;
    startWorker({
      pollMs: 1_000,
      concurrency: 5,
      push: pushThat(async () => {
        runs += 1;
        return { result: "stale" };
      }),
    });
    const alert = await alertFor();
    await sleep(100);
    for (let seq = 0; seq < 50; seq += 1) await schedulePushAlert(db, { ...alert, seq }, 0);
    expect(await waitFor(async () => runs === 50, 3_500)).toBe(true);
  });

  it("gives up on a job that never finished in any of its tries", async () => {
    let runs = 0;
    const alert = await alertFor();
    await schedulePushAlert(db, alert, 0);
    await db
      .update(schema.jobs)
      .set({ attempts: 3 })
      .where(eq(schema.jobs.key, keyOf(alert)));
    startWorker({
      push: pushThat(async () => {
        runs += 1;
        return { result: "stale" };
      }),
    });
    expect(
      await waitFor(async () => (await jobRow(db, keyOf(alert)))?.failedAt instanceof Date),
    ).toBe(true);
    expect((await jobRow(db, keyOf(alert)))?.error).toBe("never finished");
    expect(runs).toBe(0);
  });

  it("closing waits for the running job and saves its result", async () => {
    const alert = await alertFor();
    let started = false;
    const worker = startWorker({
      push: pushThat(async () => {
        started = true;
        await sleep(400);
        return { result: "stale" };
      }),
    });
    await schedulePushAlert(db, alert, 0);
    await waitFor(async () => started);
    await worker.close();
    expect((await jobRow(db, keyOf(alert)))?.doneAt).toBeInstanceOf(Date);
  });

  it("gives up on an unknown job and on damaged data, and carries on", async () => {
    const errors: string[] = [];
    const log: Logger = { ...silentLogger, error: (msg) => void errors.push(msg) };
    await add("unknown");
    await addJob(db, { key: "damaged", name: JOB.purgeEvents, data: {} });
    await db
      .update(schema.jobs)
      .set({ name: JOB.pushVerify })
      .where(eq(schema.jobs.key, "damaged"));
    await addJob(db, { key: "every-sweep-pending", name: JOB.sweepPending, data: {} });
    startWorker({ log });
    expect(await waitFor(async () => (await jobRow(db, "unknown"))?.failedAt instanceof Date)).toBe(
      true,
    );
    expect((await jobRow(db, "unknown"))?.error).toBe("unknown job test");
    expect(errors).toContain("job failed");
    await db
      .update(schema.jobs)
      .set({ attempts: 2, runAt: sql`now()` })
      .where(eq(schema.jobs.key, "damaged"));
    expect(await waitFor(async () => (await jobRow(db, "damaged"))?.failedAt instanceof Date)).toBe(
      true,
    );
    expect((await jobRow(db, "damaged"))?.error).toBe("invalid job data");
    expect(
      await waitFor(async () => (await jobRow(db, "every-sweep-pending"))?.attempts === 1),
    ).toBe(true);
  });
});
