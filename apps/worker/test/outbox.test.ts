// The outbox reader against real Postgres: order per order, exactly one handler run per row
// with two workers, retries with backoff, and a crash between handling and marking.
import { applyOrderTransition, schema, sql, type Database } from "@ordorago/db";
import { commitReady, recall, requestReady } from "@ordorago/shared/orders";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createLogger, silentLogger } from "../src/log.ts";
import { Backoff, processNextOutboxRow, startOutboxLoop, type OutboxRow } from "../src/outbox.ts";
import { newOrder, openDb, outboxFor, staff, waitFor } from "./helpers.ts";

let db: Database;
let closeDb: () => Promise<void>;
let db2: Database;
let closeDb2: () => Promise<void>;

beforeAll(() => {
  ({ db, close: closeDb } = openDb());
  ({ db: db2, close: closeDb2 } = openDb());
});

afterAll(async () => {
  await closeDb();
  await closeDb2();
});

// Every test starts with nothing left to handle
beforeEach(async () => {
  await db
    .update(schema.outbox)
    .set({ processedAt: new Date() })
    .where(sql`processed_at is null`);
});

const system = { kind: "system" } as const;

/** One order with three outbox rows, oldest first: ready (cycle 1), recalled, ready (cycle 2). */
async function orderWithThreeRows() {
  const order = await newOrder(db);
  const t = Date.now() - 60_000;
  const step = async (fn: Parameters<typeof applyOrderTransition>[2]) => {
    const r = await applyOrderTransition(db, order.id, fn);
    if (!r.ok) throw new Error(r.error.code);
  };
  await step((s) => requestReady(s, new Date(t), staff));
  await step((s) => commitReady(s, new Date(t + 3_000), system));
  await step((s) => recall(s, new Date(t + 10_000), staff));
  await step((s) => requestReady(s, new Date(t + 20_000), staff));
  await step((s) => commitReady(s, new Date(t + 23_000), system));
  return order.id;
}

function recorder() {
  const seen: OutboxRow[] = [];
  const dispatch = async (row: OutboxRow) => {
    seen.push(row);
  };
  return { seen, dispatch };
}

describe("processNextOutboxRow", () => {
  it("handles rows oldest first and marks each one processed", async () => {
    const orderId = await orderWithThreeRows();
    const { seen, dispatch } = recorder();
    const backoff = new Backoff();
    while ((await processNextOutboxRow(db, dispatch, backoff, silentLogger)) !== "none");
    expect(seen.map((r) => r.kind)).toEqual(["order.ready", "order.recalled", "order.ready"]);
    expect((await outboxFor(db, orderId)).every((r) => r.processedAt !== null)).toBe(true);
  });

  it("answers 'none' when nothing is waiting", async () => {
    expect(await processNextOutboxRow(db, recorder().dispatch, new Backoff(), silentLogger)).toBe(
      "none",
    );
  });

  it("never handles a later row of an order while an earlier one is being handled", async () => {
    const first = await orderWithThreeRows();
    const other = await orderWithThreeRows();
    const { seen, dispatch } = recorder();

    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    // Worker A takes the first row of `first` and holds it
    const a = processNextOutboxRow(
      db,
      async (row) => {
        expect(row.orderId).toBe(first);
        await held;
      },
      new Backoff(),
      silentLogger,
    );
    await new Promise((r) => setTimeout(r, 200));

    // Worker B skips `first` entirely and goes on with `other`
    expect(await processNextOutboxRow(db2, dispatch, new Backoff(), silentLogger)).toBe(
      "processed",
    );
    expect(seen.map((r) => r.orderId)).toEqual([other]);

    release();
    expect(await a).toBe("processed");
  });

  it("retries a failed row later, keeps its order's later rows waiting, and lets other orders through", async () => {
    const failing = await orderWithThreeRows();
    const other = await orderWithThreeRows();
    let now = Date.now();
    const clock = () => new Date(now);
    const backoff = new Backoff(1_000);
    const seen: string[] = [];
    let fail = true;
    const dispatch = async (row: OutboxRow) => {
      if (row.orderId === failing && fail) throw new Error("provider down");
      seen.push(`${row.orderId === failing ? "failing" : "other"}:${row.kind}`);
    };

    const errors: string[] = [];
    const log = createLogger((line) => errors.push(line));
    expect(await processNextOutboxRow(db, dispatch, backoff, log, clock)).toBe("failed");
    const [firstRow] = await outboxFor(db, failing);
    expect(firstRow?.attempts).toBe(1);
    expect(firstRow?.processedAt).toBeNull();
    expect(errors.join("")).toContain("provider down");

    // While it backs off, the other order is handled and the failing one waits
    while ((await processNextOutboxRow(db, dispatch, backoff, log, clock)) !== "none");
    expect(seen).toEqual(["other:order.ready", "other:order.recalled", "other:order.ready"]);

    // After the backoff, it is tried again and its rows go out in order
    fail = false;
    now += 1_001;
    while ((await processNextOutboxRow(db, dispatch, backoff, log, clock)) !== "none");
    expect(seen.slice(3)).toEqual([
      "failing:order.ready",
      "failing:order.recalled",
      "failing:order.ready",
    ]);
    expect(other).not.toBe(failing);
  });

  it("a crash after handling but before marking: the row is handled again (at least once)", async () => {
    const orderId = await orderWithThreeRows();
    const { seen, dispatch } = recorder();
    await db.execute(sql`
      create function test_fail_mark() returns trigger language plpgsql as $$
      begin raise exception 'simulated crash'; end; $$;
      create trigger test_fail_mark before update of processed_at on outbox
      for each row when (new.processed_at is not null) execute function test_fail_mark();
    `);
    try {
      await expect(
        processNextOutboxRow(db, dispatch, new Backoff(), silentLogger),
      ).rejects.toThrow();
    } finally {
      await db.execute(sql`drop trigger test_fail_mark on outbox; drop function test_fail_mark();`);
    }
    expect((await outboxFor(db, orderId))[0]?.processedAt).toBeNull();

    expect(await processNextOutboxRow(db, dispatch, new Backoff(), silentLogger)).toBe("processed");
    expect(seen.map((r) => r.id)).toEqual([seen[0]?.id, seen[0]?.id]);
  });

  it("two workers on one outbox: every row handled exactly once, each order in order", async () => {
    const orders = await Promise.all(Array.from({ length: 8 }, () => orderWithThreeRows()));
    const seen: OutboxRow[] = [];
    const dispatch = async (row: OutboxRow) => {
      await new Promise((r) => setTimeout(r, Math.random() * 10));
      seen.push(row);
    };
    const drain = async (pool: Database) => {
      const backoff = new Backoff();
      while ((await processNextOutboxRow(pool, dispatch, backoff, silentLogger)) !== "none");
    };
    await Promise.all([drain(db), drain(db2)]);

    expect(seen).toHaveLength(orders.length * 3);
    expect(new Set(seen.map((r) => r.id)).size).toBe(seen.length);
    for (const orderId of orders) {
      const ids = seen.filter((r) => r.orderId === orderId).map((r) => r.id);
      expect(ids).toEqual([...ids].sort((x, y) => x - y));
    }
  });
});

describe("Backoff", () => {
  it("doubles the wait with each attempt, up to the cap", () => {
    const b = new Backoff(1_000, 8_000);
    expect([1, 2, 3, 4, 5, 9].map((n) => b.delayFor(n))).toEqual([
      1_000, 2_000, 4_000, 8_000, 8_000, 8_000,
    ]);
    expect(b.delayFor(0)).toBe(1_000);
  });

  it("forgets a row once it succeeds", () => {
    const b = new Backoff(1_000);
    b.failed(7, 1, 0);
    expect(b.waiting(500)).toEqual([7]);
    expect(b.waiting(1_500)).toEqual([]);
    b.failed(7, 1, 0);
    b.succeeded(7);
    expect(b.waiting(500)).toEqual([]);
  });
});

describe("startOutboxLoop", () => {
  it("drains new rows as they arrive, then stops cleanly", async () => {
    const { seen, dispatch } = recorder();
    const loop = startOutboxLoop(db, dispatch, { pollMs: 50, log: silentLogger });
    const orderId = await orderWithThreeRows();
    expect(await waitFor(async () => seen.filter((r) => r.orderId === orderId).length === 3)).toBe(
      true,
    );
    await loop.stop();
  });

  it("keeps running after a database error and logs it", async () => {
    const lines: string[] = [];
    await db.execute(sql`
      create function test_fail_mark2() returns trigger language plpgsql as $$
      begin raise exception 'database hiccup'; end; $$;
      create trigger test_fail_mark2 before update of processed_at on outbox
      for each row when (new.processed_at is not null) execute function test_fail_mark2();
    `);
    const { seen, dispatch } = recorder();
    const loop = startOutboxLoop(db, dispatch, {
      pollMs: 50,
      log: createLogger((l) => lines.push(l)),
    });
    const orderId = await orderWithThreeRows();
    try {
      expect(await waitFor(async () => lines.some((l) => l.includes("outbox reader error")))).toBe(
        true,
      );
    } finally {
      await db.execute(
        sql`drop trigger test_fail_mark2 on outbox; drop function test_fail_mark2();`,
      );
    }
    expect(
      await waitFor(async () => (await outboxFor(db, orderId)).every((r) => r.processedAt)),
    ).toBe(true);
    expect(seen.length).toBeGreaterThanOrEqual(3);
    await loop.stop();
  });
});
