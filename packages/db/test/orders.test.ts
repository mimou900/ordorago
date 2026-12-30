import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import {
  READY_UNDO_WINDOW_MS,
  acknowledge,
  collect,
  commitReady,
  recall,
  requestReady,
  undoCollect,
  type Actor,
} from "@ordorago/shared/orders";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import {
  ORDER_EVENTS_RETENTION_MONTHS,
  applyOrderTransition,
  connect,
  insertOrder,
  purgeExpiredOrderEvents,
  type Database,
} from "../src/index.ts";
import {
  branches,
  devices,
  notifications,
  orderEvents,
  orders,
  organizations,
  outbox,
  subscriptions,
} from "../src/schema.ts";

const T0 = new Date("2026-11-02T12:00:00.000Z");
const at = (ms: number) => new Date(T0.getTime() + ms);
const staff: Actor = { kind: "staff", userId: "staff-1" };
const otherStaff: Actor = { kind: "staff", userId: "staff-2" };
const customer: Actor = { kind: "customer" };
const system: Actor = { kind: "system" };

let db: Database;
let closeDb: () => Promise<void>;
// A second, independent connection pool for real concurrency
let db2: Database;
let closeDb2: () => Promise<void>;

beforeAll(() => {
  ({ db, close: closeDb } = connect(inject("databaseUrl")));
  ({ db: db2, close: closeDb2 } = connect(inject("databaseUrl")));
});

afterAll(async () => {
  await closeDb();
  await closeDb2();
});

/** The single value a test expects to exist; fails the test clearly if it does not. */
function only<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`expected ${what}`);
  return value;
}

async function makeBranch() {
  const [org] = await db.insert(organizations).values({ name: "Test", country: "LT" }).returning();
  const [branch] = await db
    .insert(branches)
    .values({
      orgId: only(org, "an organization").id,
      name: "Branch",
      slug: `b-${randomBytes(6).toString("hex")}`,
      timezone: "Europe/Vilnius",
      defaultLocale: "lt",
      pickupText: "Prie prekystalio",
      settings: {
        reminderDelaySeconds: 120,
        maxReminders: 2,
        autoCloseHours: 4,
        orderQr: "staff",
        guard: "open",
        place: null,
        counter: "one",
        numberFormat: { kind: "range", min: 1, max: 999 },
        languages: ["lt"],
      },
    })
    .returning();
  return only(branch, "a branch").id;
}

const token = () => randomBytes(16).toString("base64url");

async function newOrder(branchId: string, number = "034", serviceDate = "2026-11-02") {
  return insertOrder(db, {
    branchId,
    number,
    serviceDate,
    source: "customer",
    actor: customer,
    now: T0,
  });
}

const eventsFor = (orderId: string) =>
  db.select().from(orderEvents).where(eq(orderEvents.orderId, orderId)).orderBy(orderEvents.id);
const outboxFor = (orderId: string) =>
  db.select().from(outbox).where(eq(outbox.orderId, orderId)).orderBy(outbox.id);
const orderRow = async (orderId: string) =>
  only((await db.select().from(orders).where(eq(orders.id, orderId)))[0], "the order row");

// ---------------------------------------------------------------- migrations

describe("migrations", () => {
  it("backfill gives orders from before recall their real READY count as ready_cycle", async () => {
    const { order } = await newOrder(await makeBranch());
    await applyOrderTransition(db, order.id, (s) => requestReady(s, T0, staff));
    await applyOrderTransition(db, order.id, (s) => commitReady(s, at(3000), system));
    const untouched = (await newOrder(await makeBranch())).order;
    // As an order written before migration 0003 would look
    await db.update(orders).set({ readyCycle: 0 }).where(eq(orders.id, order.id));

    const dir = new URL("../migrations/", import.meta.url);
    const file = only(
      readdirSync(dir).find((f) => f.endsWith("_order_ready_cycle_backfill.sql")),
      "the backfill migration",
    );
    await db.execute(sql.raw(readFileSync(new URL(file, dir), "utf8")));

    expect((await orderRow(order.id)).readyCycle).toBe(1);
    expect((await orderRow(untouched.id)).readyCycle).toBe(0);
  });
  it("apply cleanly from an empty database", async () => {
    const tables = await db.execute<{ table_name: string }>(
      sql`select table_name from information_schema.tables where table_schema = 'public' order by 1`,
    );
    expect(tables.map((t) => t.table_name)).toEqual([
      "account",
      "arrivals",
      "billing",
      "branches",
      "devices",
      "invitations",
      "jobs",
      "logos",
      "memberships",
      "notifications",
      "order_events",
      "orders",
      "organizations",
      "outbox",
      "qr_codes",
      "rate_limits",
      "session",
      "short_lived",
      "staff_pins",
      "stripe_events",
      "subscriptions",
      "user",
      "verification",
    ]);
  });
});

// ---------------------------------------------------------------- creating and sharing orders

describe("insertOrder", () => {
  it("creates a WAITING order with a 'created' event and no outbox row", async () => {
    const branchId = await makeBranch();
    const { order, created } = await newOrder(branchId);
    expect(created).toBe(true);
    expect(order.status).toBe("WAITING");
    expect((await eventsFor(order.id)).map((e) => e.type)).toEqual(["created"]);
    expect(await outboxFor(order.id)).toEqual([]);
  });

  it("returns the same order to every phone typing the same number on the same day", async () => {
    const branchId = await makeBranch();
    const first = await newOrder(branchId);
    const second = await newOrder(branchId);
    expect(second.created).toBe(false);
    expect(second.order.id).toBe(first.order.id);
    expect(await eventsFor(first.order.id)).toHaveLength(1);
  });

  it("gives two phones connecting at the same moment the same order", async () => {
    const branchId = await makeBranch();
    const input = {
      branchId,
      number: "077",
      serviceDate: "2026-11-02",
      source: "customer" as const,
      actor: customer,
      now: T0,
    };
    const [a, b] = await Promise.all([insertOrder(db, input), insertOrder(db2, input)]);
    expect(a.order.id).toBe(b.order.id);
    expect([a.created, b.created].sort()).toEqual([false, true]);
  });

  it("generates a 128-bit public token as base64url (22 characters)", async () => {
    const { order } = await newOrder(await makeBranch());
    expect(order.publicToken).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(Buffer.from(order.publicToken, "base64url")).toHaveLength(16);
  });

  it("never gives two orders the same token", async () => {
    const branchId = await makeBranch();
    const created = await Promise.all(
      Array.from({ length: 50 }, (_, i) => newOrder(branchId, String(100 + i).padStart(3, "0"))),
    );
    const tokens = created.map((c) => c.order.publicToken);
    expect(new Set(tokens).size).toBe(50);
  });

  it("ignores a token supplied by the caller", async () => {
    const branchId = await makeBranch();
    // A plain object with an extra field, as an untyped API handler might pass through
    const input = {
      branchId,
      number: "088",
      serviceDate: "2026-11-02",
      source: "customer" as const,
      actor: customer,
      now: T0,
      publicToken: "attacker-chosen-token",
    };
    const { order } = await insertOrder(db, input);
    expect(order.publicToken).not.toBe("attacker-chosen-token");
    expect(order.publicToken).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it("gives every phone on a shared order the same token", async () => {
    const branchId = await makeBranch();
    const first = await newOrder(branchId, "099");
    const second = await newOrder(branchId, "099");
    expect(second.order.publicToken).toBe(first.order.publicToken);
  });

  it("allows the same number on another service day", async () => {
    const branchId = await makeBranch();
    const today = await newOrder(branchId, "034", "2026-11-02");
    const tomorrow = await newOrder(branchId, "034", "2026-11-03");
    expect(tomorrow.order.id).not.toBe(today.order.id);
  });

  it("allows the number again once the earlier order is closed", async () => {
    const branchId = await makeBranch();
    const { order } = await newOrder(branchId);
    await applyOrderTransition(db, order.id, (s) => requestReady(s, T0, staff));
    await applyOrderTransition(db, order.id, (s) => commitReady(s, at(3000), system));
    await applyOrderTransition(db, order.id, (s) => collect(s, at(60_000), staff));
    const again = await newOrder(branchId);
    expect(again.created).toBe(true);
    expect(again.order.id).not.toBe(order.id);
  });

  it("the database itself refuses a second open order with the same number", async () => {
    const branchId = await makeBranch();
    await newOrder(branchId, "050");
    await expect(
      db.insert(orders).values({
        branchId,
        number: "050",
        serviceDate: "2026-11-02",
        source: "staff",
        publicToken: token(),
      }),
    ).rejects.toMatchObject({ cause: { code: "23505" } });
  });
});

// ---------------------------------------------------------------- one transaction: order + event + outbox

describe("applyOrderTransition", () => {
  it("READY tap: sets the pending field, records the event, writes no outbox row", async () => {
    const { order } = await newOrder(await makeBranch());
    const result = await applyOrderTransition(db, order.id, (s) => requestReady(s, T0, staff));
    expect(result.ok).toBe(true);
    const row = await orderRow(order.id);
    expect(row.status).toBe("WAITING");
    expect(row.readyPendingUntil).toEqual(at(READY_UNDO_WINDOW_MS));
    const events = await eventsFor(order.id);
    expect(events.at(-1)).toMatchObject({
      type: "ready_requested",
      actorKind: "staff",
      actorUserId: "staff-1",
    });
    expect(await outboxFor(order.id)).toEqual([]);
  });

  it("a shared device's tap names the device, not a person (Task 17)", async () => {
    const branchId = await makeBranch();
    const [device] = await db
      .insert(devices)
      .values({ branchId, name: "Front counter", mode: "queue", keyHash: token() })
      .returning();
    const deviceId = only(device, "a device").id;
    const { order } = await newOrder(branchId);
    const tablet: Actor = { kind: "staff", deviceId };
    await applyOrderTransition(db, order.id, (s) => requestReady(s, T0, tablet));
    expect((await eventsFor(order.id)).at(-1)).toMatchObject({
      type: "ready_requested",
      actorKind: "staff",
      actorUserId: null,
      actorDeviceId: deviceId,
    });
    // A person's tap names the person and no device
    const other = (await newOrder(branchId, "035")).order;
    await applyOrderTransition(db, other.id, (s) => requestReady(s, T0, staff));
    expect((await eventsFor(other.id)).at(-1)).toMatchObject({
      actorUserId: "staff-1",
      actorDeviceId: null,
    });
  });

  it("commit after 3 s: READY, a 'ready' event, and an outbox row pointing at that event", async () => {
    const { order } = await newOrder(await makeBranch());
    await applyOrderTransition(db, order.id, (s) => requestReady(s, T0, staff));
    const result = await applyOrderTransition(db, order.id, (s) =>
      commitReady(s, at(3000), system),
    );
    expect(result.ok).toBe(true);

    const row = await orderRow(order.id);
    expect(row).toMatchObject({ status: "READY", readyPendingUntil: null, readyAt: at(3000) });
    const ready = only(
      (await eventsFor(order.id)).find((e) => e.type === "ready"),
      "a 'ready' event",
    );
    expect(ready).toMatchObject({ actorKind: "system", actorUserId: null });
    expect(await outboxFor(order.id)).toMatchObject([
      { kind: "order.ready", eventId: ready.id, processedAt: null, attempts: 0 },
    ]);
  });

  it("a rejected transition writes nothing at all", async () => {
    const { order } = await newOrder(await makeBranch());
    await applyOrderTransition(db, order.id, (s) => requestReady(s, T0, staff));
    const before = await eventsFor(order.id);
    const result = await applyOrderTransition(db, order.id, (s) =>
      commitReady(s, at(2999), system),
    );
    expect(result).toEqual({ ok: false, error: { code: "window_open" } });
    expect(await eventsFor(order.id)).toEqual(before);
    expect((await orderRow(order.id)).status).toBe("WAITING");
  });

  it("all three writes or none: if the outbox write fails, the order and event roll back", async () => {
    const { order } = await newOrder(await makeBranch());
    await applyOrderTransition(db, order.id, (s) => requestReady(s, T0, staff));
    const eventsBefore = await eventsFor(order.id);

    await db.execute(sql`
      create function test_fail_outbox() returns trigger language plpgsql as $$
      begin raise exception 'simulated outbox failure'; end; $$;
      create trigger test_fail_outbox before insert on outbox
      for each row execute function test_fail_outbox();
    `);
    try {
      await expect(
        applyOrderTransition(db, order.id, (s) => commitReady(s, at(3000), system)),
      ).rejects.toThrow();
    } finally {
      await db.execute(sql`
        drop trigger test_fail_outbox on outbox;
        drop function test_fail_outbox();
      `);
    }

    const row = await orderRow(order.id);
    expect(row.status).toBe("WAITING");
    expect(row.readyPendingUntil).toEqual(at(3000));
    expect(await eventsFor(order.id)).toEqual(eventsBefore);
    expect(await outboxFor(order.id)).toEqual([]);
  });

  it("two tablets tapping READY at the same moment: one window, one event", async () => {
    const { order } = await newOrder(await makeBranch());
    const results = await Promise.all([
      applyOrderTransition(db, order.id, (s) => requestReady(s, T0, staff)),
      applyOrderTransition(db2, order.id, (s) => requestReady(s, at(10), otherStaff)),
    ]);
    const codes = results.map((r) => (r.ok ? "ok" : r.error.code)).sort();
    expect(codes).toEqual(["ok", "ready_already_pending"]);
    const requested = (await eventsFor(order.id)).filter((e) => e.type === "ready_requested");
    expect(requested).toHaveLength(1);
  });

  it("the commit job running twice at once (worker restart): one READY, one outbox row", async () => {
    const { order } = await newOrder(await makeBranch());
    await applyOrderTransition(db, order.id, (s) => requestReady(s, T0, staff));
    const results = await Promise.all([
      applyOrderTransition(db, order.id, (s) => commitReady(s, at(3000), system)),
      applyOrderTransition(db2, order.id, (s) => commitReady(s, at(3001), system)),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect((await eventsFor(order.id)).filter((e) => e.type === "ready")).toHaveLength(1);
    expect(await outboxFor(order.id)).toHaveLength(1);
  });

  it("recall: WAITING again, acknowledgement cleared, one event and one outbox row", async () => {
    const { order } = await newOrder(await makeBranch());
    await applyOrderTransition(db, order.id, (s) => requestReady(s, T0, staff));
    await applyOrderTransition(db, order.id, (s) => commitReady(s, at(3000), system));
    await applyOrderTransition(db, order.id, (s) => acknowledge(s, at(5000), customer));

    const result = await applyOrderTransition(db, order.id, (s) => recall(s, at(20_000), staff));
    expect(result.ok).toBe(true);
    expect(await orderRow(order.id)).toMatchObject({
      status: "WAITING",
      readyAt: null,
      acknowledgedAt: null,
      recalledAt: at(20_000),
      readyCycle: 1,
    });
    const recalled = only(
      (await eventsFor(order.id)).find((e) => e.type === "ready_recalled"),
      "a 'ready_recalled' event",
    );
    expect(recalled).toMatchObject({
      actorKind: "staff",
      actorUserId: "staff-1",
      payload: { cycle: 1 },
    });
    expect((await outboxFor(order.id)).at(-1)).toMatchObject({
      kind: "order.recalled",
      eventId: recalled.id,
    });
  });

  it("recall then READY again: cycle 2 is saved, so the second alert has its own key", async () => {
    const { order } = await newOrder(await makeBranch());
    await applyOrderTransition(db, order.id, (s) => requestReady(s, T0, staff));
    await applyOrderTransition(db, order.id, (s) => commitReady(s, at(3000), system));
    await applyOrderTransition(db, order.id, (s) => recall(s, at(20_000), staff));
    await applyOrderTransition(db, order.id, (s) => requestReady(s, at(30_000), staff));
    await applyOrderTransition(db, order.id, (s) => commitReady(s, at(33_000), system));

    expect(await orderRow(order.id)).toMatchObject({
      status: "READY",
      readyAt: at(33_000),
      recalledAt: null,
      readyCycle: 2,
    });
    const readyEvents = (await eventsFor(order.id)).filter((e) => e.type === "ready");
    expect(readyEvents.map((e) => e.payload)).toEqual([{ cycle: 1 }, { cycle: 2 }]);
    expect((await outboxFor(order.id)).map((o) => o.kind)).toEqual([
      "order.ready",
      "order.recalled",
      "order.ready",
    ]);
  });

  it("recall and collect at the same moment: exactly one wins", async () => {
    const { order } = await newOrder(await makeBranch());
    await applyOrderTransition(db, order.id, (s) => requestReady(s, T0, staff));
    await applyOrderTransition(db, order.id, (s) => commitReady(s, at(3000), system));
    const results = await Promise.all([
      applyOrderTransition(db, order.id, (s) => recall(s, at(20_000), staff)),
      applyOrderTransition(db2, order.id, (s) => collect(s, at(20_000), otherStaff)),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const kinds = (await outboxFor(order.id)).map((o) => o.kind);
    expect(kinds).toHaveLength(2);
  });

  it("undoing COLLECTED clears collected_at and closed_at in the database", async () => {
    const { order } = await newOrder(await makeBranch());
    await applyOrderTransition(db, order.id, (s) => requestReady(s, T0, staff));
    await applyOrderTransition(db, order.id, (s) => commitReady(s, at(3000), system));
    await applyOrderTransition(db, order.id, (s) => collect(s, at(60_000), staff));
    expect(await orderRow(order.id)).toMatchObject({ status: "COLLECTED", closedAt: at(60_000) });

    await applyOrderTransition(db, order.id, (s) => undoCollect(s, at(90_000), staff));
    expect(await orderRow(order.id)).toMatchObject({
      status: "READY",
      collectedAt: null,
      closedAt: null,
    });
    expect((await outboxFor(order.id)).map((o) => o.kind)).toEqual([
      "order.ready",
      "order.collected",
      "order.reopened",
    ]);
  });

  it("reports an unknown order without writing anything", async () => {
    const result = await applyOrderTransition(db, "00000000-0000-4000-8000-000000000000", (s) =>
      requestReady(s, T0, staff),
    );
    expect(result).toEqual({ ok: false, error: { code: "order_not_found" } });
  });
});

// ---------------------------------------------------------------- notification idempotency

describe("notifications", () => {
  async function subscribedOrder() {
    const { order } = await newOrder(await makeBranch());
    const [sub] = await db
      .insert(subscriptions)
      .values({ orderId: order.id, channel: "webpush", locale: "lt" })
      .returning();
    return { orderId: order.id, subscriptionId: only(sub, "a subscription").id };
  }

  it("one READY alert per subscription, channel and cycle: a replay is refused", async () => {
    const key = { ...(await subscribedOrder()), channel: "webpush", kind: "ready" } as const;
    await db.insert(notifications).values({ ...key, cycle: 1 });
    await expect(db.insert(notifications).values({ ...key, cycle: 1 })).rejects.toMatchObject({
      cause: { code: "23505" },
    });
  });

  it("the READY after a recall (cycle 2) is a new alert, not a duplicate", async () => {
    const key = { ...(await subscribedOrder()), channel: "webpush", kind: "ready" } as const;
    await db.insert(notifications).values({ ...key, cycle: 1 });
    await db.insert(notifications).values({ ...key, cycle: 2 });
    expect(
      await db.select().from(notifications).where(eq(notifications.orderId, key.orderId)),
    ).toHaveLength(2);
  });

  it("accepts the 'correction' kind and requires a cycle", async () => {
    const key = { ...(await subscribedOrder()), channel: "webpush" } as const;
    await db.insert(notifications).values({ ...key, kind: "correction", cycle: 1 });
    await expect(
      db.execute(
        sql`insert into notifications (order_id, channel, kind) values (${key.orderId}, 'webpush', 'ready')`,
      ),
    ).rejects.toMatchObject({ cause: { code: "23502" } });
  });
});

// ---------------------------------------------------------------- append-only audit log

describe("order_events", () => {
  it("rejects UPDATE and DELETE", async () => {
    const { order } = await newOrder(await makeBranch());
    const condition = and(eq(orderEvents.orderId, order.id), eq(orderEvents.type, "created"));
    // Drizzle wraps the database error; the trigger's own error is the cause
    const appendOnly = {
      cause: { message: "order_events is append-only (UPDATE rejected)", code: "23001" },
    };
    await expect(
      db.update(orderEvents).set({ type: "tampered" }).where(condition),
    ).rejects.toMatchObject(appendOnly);
    await expect(db.delete(orderEvents).where(condition)).rejects.toMatchObject({
      cause: { message: "order_events is append-only (DELETE rejected)", code: "23001" },
    });
    expect(await eventsFor(order.id)).toHaveLength(1);
  });

  it("refuses to write a payload with personal data, and writes nothing else either", async () => {
    const { order } = await newOrder(await makeBranch());
    const leaky = (state: Parameters<Parameters<typeof applyOrderTransition>[2]>[0]) => ({
      ok: true as const,
      value: {
        state: { ...state, acknowledgedAt: at(5000) },
        event: {
          type: "acknowledged" as const,
          actor: customer,
          at: at(5000),
          payload: { phone: "+37060000000" },
        },
        outbox: { kind: "order.acknowledged" as const },
      },
    });
    await expect(applyOrderTransition(db, order.id, leaky)).rejects.toThrow(
      /personal data guard: acknowledged payload rejected/,
    );
    expect((await orderRow(order.id)).acknowledgedAt).toBeNull();
    expect(await eventsFor(order.id)).toHaveLength(1);
    expect(await outboxFor(order.id)).toEqual([]);
  });
});

// ---------------------------------------------------------------- retention (24 months)

describe("purgeExpiredOrderEvents", () => {
  const OLD = new Date("2023-01-15T10:00:00.000Z");

  /** Inserts an event dated `createdAt` (inserting is always allowed) and returns its id. */
  async function eventAt(orderId: string, createdAt: Date) {
    const [row] = await db
      .insert(orderEvents)
      .values({ orderId, type: "expired", actorKind: "system", payload: {}, createdAt })
      .returning({ id: orderEvents.id });
    return only(row, "an event").id;
  }

  it("keeps events for 24 months", () => {
    expect(ORDER_EVENTS_RETENTION_MONTHS).toBe(24);
  });

  it("deletes events older than 24 months and their outbox rows, and keeps newer ones", async () => {
    const { order } = await newOrder(await makeBranch());
    const oldId = await eventAt(order.id, OLD);
    await db.insert(outbox).values({ orderId: order.id, eventId: oldId, kind: "order.expired" });
    const recentId = await eventAt(order.id, new Date(Date.now() - 23 * 31 * 24 * 3600 * 1000));

    const purged = await purgeExpiredOrderEvents(db);
    expect(purged.events).toBeGreaterThanOrEqual(1);
    expect(purged.outbox).toBeGreaterThanOrEqual(1);

    const remaining = (await eventsFor(order.id)).map((e) => e.id);
    expect(remaining).not.toContain(oldId);
    expect(remaining).toContain(recentId);
    expect(await outboxFor(order.id)).toEqual([]);
    expect(await orderRow(order.id)).toBeDefined();
  });

  it("a normal DELETE of an old event still fails", async () => {
    const { order } = await newOrder(await makeBranch());
    const oldId = await eventAt(order.id, OLD);
    await expect(db.delete(orderEvents).where(eq(orderEvents.id, oldId))).rejects.toMatchObject({
      cause: { code: "23001" },
    });
  });

  it("the purge flag does not allow deleting a recent event", async () => {
    const { order } = await newOrder(await makeBranch());
    await expect(
      db.transaction(async (tx) => {
        await tx.execute(sql`select set_config('ordorago.retention_purge', 'on', true)`);
        await tx.delete(orderEvents).where(eq(orderEvents.orderId, order.id));
      }),
    ).rejects.toMatchObject({ cause: { code: "23001" } });
    expect(await eventsFor(order.id)).toHaveLength(1);
  });

  it("the purge flag never allows an UPDATE, even of an old event", async () => {
    const { order } = await newOrder(await makeBranch());
    const oldId = await eventAt(order.id, OLD);
    await expect(
      db.transaction(async (tx) => {
        await tx.execute(sql`select set_config('ordorago.retention_purge', 'on', true)`);
        await tx.update(orderEvents).set({ type: "tampered" }).where(eq(orderEvents.id, oldId));
      }),
    ).rejects.toMatchObject({ cause: { code: "23001" } });
  });

  it("the flag ends with the purge transaction: deleting afterwards fails again", async () => {
    const { order } = await newOrder(await makeBranch());
    await purgeExpiredOrderEvents(db);
    const oldId = await eventAt(order.id, OLD);
    await expect(db.delete(orderEvents).where(eq(orderEvents.id, oldId))).rejects.toMatchObject({
      cause: { code: "23001" },
    });
  });
});
