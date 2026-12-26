// The worker's work done in turns, as the Edge Function does it: from the READY tap to the
// queued alert, without a process that runs all the time.
import { applyOrderTransition } from "@ordorago/db";
import { requestReady } from "@ordorago/shared/orders";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { silentLogger } from "../src/log.ts";
import type { OutboxRow } from "../src/outbox.ts";
import {
  REPEAT_EVERY,
  repeatingKey,
  scheduleReadyCommit,
  scheduleRepeatingJobs,
} from "../src/queue.ts";
import { createTurn } from "../src/tick.ts";
import { clearJobs, jobRow, newOrder, openDb, orderRow, outboxFor, staff } from "./helpers.ts";

const { db, close } = openDb();
afterAll(close);

let seen: OutboxRow[] = [];
const turn = createTurn(db, {
  log: silentLogger,
  dispatch: async (row) => {
    seen.push(row);
  },
});

/** Staff tapped READY `agoMs` ago. */
async function tapped(agoMs: number) {
  const order = await newOrder(db);
  const at = new Date(Date.now() - agoMs);
  await applyOrderTransition(db, order.id, (s) => requestReady(s, at, staff));
  const pendingUntil = (await orderRow(db, order.id)).readyPendingUntil?.getTime() ?? 0;
  await scheduleReadyCommit(db, { orderId: order.id, pendingUntil });
  return order.id;
}

beforeEach(async () => {
  await clearJobs(db);
  await turn(); // Rows other test files left behind
  seen = [];
});

describe("a turn", () => {
  it("commits a READY whose window ended and handles its outbox row at once", async () => {
    const id = await tapped(10_000);
    expect(await turn()).toEqual({ outbox: 1, jobs: 1 });
    expect((await orderRow(db, id)).status).toBe("READY");
    expect(seen.map((r) => [r.orderId, r.kind])).toEqual([[id, "order.ready"]]);
    expect((await outboxFor(db, id)).every((r) => r.processedAt)).toBe(true);
  });

  it("leaves a READY alone while it can still be undone", async () => {
    const id = await tapped(0);
    expect(await turn()).toEqual({ outbox: 0, jobs: 0 });
    expect((await orderRow(db, id)).status).toBe("WAITING");
  });

  it("does each thing once when turns overlap, in a rush", async () => {
    const ids = await Promise.all(Array.from({ length: 20 }, () => tapped(10_000)));
    const turns = await Promise.all([turn(), turn(), turn()]);
    expect(turns.reduce((n, t) => n + t.jobs, 0)).toBe(20);
    // A turn may end while another still holds the last rows; the next one finds none left
    await turn();
    expect(seen.map((r) => r.orderId).sort()).toEqual([...ids].sort());
  });

  it("runs the repeating jobs and books their next run", async () => {
    await scheduleRepeatingJobs(db);
    expect((await turn()).jobs).toBe(Object.keys(REPEAT_EVERY).length);
    const row = await jobRow(db, repeatingKey("purge-jobs"));
    expect(row?.runAt.getTime()).toBeGreaterThan(Date.now() + 50 * 60_000);
  });

  it("goes on with other orders when one row cannot be handled, and ends", async () => {
    const bad = await tapped(10_000);
    const good = await tapped(10_000);
    const handled: string[] = [];
    const failing = createTurn(db, {
      log: silentLogger,
      dispatch: async (row) => {
        if (row.orderId === bad) throw new Error("no");
        handled.push(row.orderId);
      },
    });
    await failing();
    expect(handled).toEqual([good]);
    expect((await outboxFor(db, bad))[0]).toMatchObject({ attempts: 1, processedAt: null });
  });

  it("takes no new work once its time is up", async () => {
    await tapped(10_000);
    const late = createTurn(db, { log: silentLogger, dispatch: async () => {}, maxMs: 0 });
    expect(await late()).toEqual({ outbox: 0, jobs: 0 });
  });
});
