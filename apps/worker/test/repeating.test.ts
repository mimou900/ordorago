// The repeating jobs (sweep, expiry, purges) on the real job list: each keeps one row that is
// used again, so runs never pile up. The sweep alone runs 8,640 times a day.
import { schema, type Database } from "@ordorago/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createOrdersWorker, type OrdersWorker } from "../src/jobs.ts";
import { silentLogger } from "../src/log.ts";
import { JOB, REPEAT_EVERY, repeatingKey, scheduleRepeatingJobs } from "../src/queue.ts";
import { clearJobs, jobRow, openDb, waitFor } from "./helpers.ts";

let db: Database;
let closeDb: () => Promise<void>;
let worker: OrdersWorker | undefined;

beforeAll(() => {
  ({ db, close: closeDb } = openDb());
});
beforeEach(() => clearJobs(db));
afterEach(async () => {
  await worker?.close();
  worker = undefined;
});
afterAll(() => closeDb());

const fast = Object.fromEntries(
  Object.keys(REPEAT_EVERY).map((name) => [name, 100]),
) as typeof REPEAT_EVERY;

describe("repeating jobs", () => {
  it("schedules the sweep, expiry, the purges and the review counter, once each", async () => {
    await scheduleRepeatingJobs(db);
    await scheduleRepeatingJobs(db); // a restart
    const rows = await db.select().from(schema.jobs);
    expect(rows.map((r) => r.name).sort()).toEqual(
      [
        JOB.expireOrders,
        JOB.purgeEndpoints,
        JOB.purgeEvents,
        JOB.purgeJobs,
        JOB.reviewCounter,
        JOB.sweepPending,
      ].sort(),
    );
  });

  it("runs each again and again without adding rows", async () => {
    await scheduleRepeatingJobs(db, fast);
    worker = createOrdersWorker(db, { log: silentLogger, pollMs: 25, every: fast });
    expect(
      await waitFor(async () =>
        (await db.select().from(schema.jobs)).every((row) => row.attempts >= 3),
      ),
    ).toBe(true);
    const rows = await db.select().from(schema.jobs);
    expect(rows).toHaveLength(6);
    for (const row of rows) expect(row).toMatchObject({ doneAt: null, failedAt: null });
  });

  it("a failing run is tried again at the next interval, for ever", async () => {
    await scheduleRepeatingJobs(db, fast);
    let calls = 0;
    worker = createOrdersWorker(db, {
      log: silentLogger,
      pollMs: 25,
      every: fast,
      now: () => {
        calls += 1;
        throw new Error("clock broken");
      },
    });
    const sweep = repeatingKey(JOB.sweepPending);
    expect(await waitFor(async () => ((await jobRow(db, sweep))?.attempts ?? 0) >= 5)).toBe(true);
    expect(calls).toBeGreaterThanOrEqual(5);
    expect(await jobRow(db, sweep)).toMatchObject({ failedAt: null, error: "clock broken" });
  });

  it("starts again after an older worker gave up on it", async () => {
    const key = repeatingKey(JOB.purgeJobs);
    await scheduleRepeatingJobs(db);
    await db.update(schema.jobs).set({ failedAt: new Date() });
    await scheduleRepeatingJobs(db);
    expect((await jobRow(db, key))?.failedAt).toBeNull();
  });

  it("a shorter interval brings the next run forward; a restart never pushes it back", async () => {
    const key = repeatingKey(JOB.purgeEvents);
    await scheduleRepeatingJobs(db);
    const first = (await jobRow(db, key))?.runAt.getTime();
    await scheduleRepeatingJobs(db);
    expect((await jobRow(db, key))?.runAt.getTime()).toBe(first);

    await db.update(schema.jobs).set({ runAt: new Date(Date.now() + 86_400_000) });
    await scheduleRepeatingJobs(db, fast);
    expect((await jobRow(db, key))?.runAt.getTime()).toBeLessThan(Date.now() + 5_000);
  });
});
