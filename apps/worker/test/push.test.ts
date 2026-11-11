// Web push alerts (Task 15): READY, re-alerts every 30 s until "I'm coming", the recall
// correction and cancelled; idempotent per subscription, cycle and re-alert (rule 3);
// stale alerts dropped; dead subscriptions revoked. A fake push service stands in.
import { randomBytes } from "node:crypto";
import {
  applyOrderTransition,
  eq,
  schema,
  sealSecret,
  secretKey,
  type Database,
} from "@ordorago/db";
import { acknowledge, cancel, commitReady, recall, requestReady } from "@ordorago/shared/orders";
import { MAX_REALERTS, REALERT_EVERY_MS, pushPayloadSchema } from "@ordorago/shared/push";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createLogger } from "../src/log.ts";
import {
  PushSendError,
  createPushAlerts,
  createPushJobs,
  type PushSend,
  type PushTarget,
} from "../src/push.ts";
import { newOrder, openDb, staff, system } from "./helpers.ts";

const { db, close } = openDb();
afterAll(async () => {
  await close();
});

const key = secretKey(randomBytes(32).toString("base64url"));
const log = createLogger(() => undefined);

let sent: { endpoint: string; payload: ReturnType<typeof pushPayloadSchema.parse> }[];
let refuse: Map<string, number | null>;
const send: PushSend = async (target: PushTarget, payload) => {
  if (refuse.has(target.endpoint)) throw new PushSendError(refuse.get(target.endpoint) ?? null);
  sent.push({ endpoint: target.endpoint, payload: pushPayloadSchema.parse(JSON.parse(payload)) });
};
let scheduled: { data: { orderId: string; cycle: number; seq: number }; delayMs: number }[];
const alerts = createPushAlerts(db, { key, send, log });
const jobs = createPushJobs(db, alerts, async (data, delayMs) => {
  scheduled.push({ data, delayMs });
});

beforeEach(() => {
  sent = [];
  refuse = new Map();
  scheduled = [];
});

async function counterCode(branchId: string) {
  await db
    .insert(schema.qrCodes)
    .values({ branchId, kind: "counter", shortCode: randomBytes(4).toString("hex") })
    .onConflictDoNothing();
}

async function phone(orderId: string, locale = "en") {
  const endpoint = `https://fcm.googleapis.com/fcm/send/${randomBytes(8).toString("hex")}`;
  const [row] = await db
    .insert(schema.subscriptions)
    .values({
      orderId,
      channel: "webpush",
      locale,
      endpointEncrypted: sealSecret(
        key,
        JSON.stringify({ endpoint, keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) } }),
      ),
    })
    .returning();
  return { endpoint, id: (row as { id: string }).id };
}

async function readyOrder(phones = 1, locale = "en") {
  const order = await newOrder(db);
  await counterCode(order.branchId);
  const subs = [];
  for (let i = 0; i < phones; i += 1) subs.push(await phone(order.id, locale));
  await applyOrderTransition(db, order.id, (s) =>
    requestReady(s, new Date(Date.now() - 10_000), staff),
  );
  await applyOrderTransition(db, order.id, (s) => commitReady(s, new Date(), system));
  return { order, subs };
}

const notes = (orderId: string) =>
  db.select().from(schema.notifications).where(eq(schema.notifications.orderId, orderId));

describe("READY", () => {
  it("each phone gets one READY push in its language, recorded as provider_accepted", async () => {
    const { order, subs } = await readyOrder(2, "lt");
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    expect(sent.map((s) => s.endpoint).sort()).toEqual(subs.map((s) => s.endpoint).sort());
    expect(sent[0]?.payload).toMatchObject({ kind: "ready", coming: "Jau einu" });
    expect(sent[0]?.payload.title).toContain(order.number);
    const rows = await notes(order.id);
    expect(rows).toHaveLength(2);
    expect(
      rows.every((r) => r.status === "provider_accepted" && r.kind === "ready" && r.seq === 0),
    ).toBe(true);
  });

  it("books the first re-alert 30 seconds later", async () => {
    const { order } = await readyOrder();
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    expect(scheduled).toEqual([
      { data: { orderId: order.id, cycle: 1, seq: 1 }, delayMs: REALERT_EVERY_MS },
    ]);
  });

  it("a replayed outbox row sends nothing twice (rule 3)", async () => {
    const { order } = await readyOrder();
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    expect(sent).toHaveLength(1);
    expect(await notes(order.id)).toHaveLength(1);
  });

  it("ignores rows that are not alerts", async () => {
    const { order } = await readyOrder();
    await jobs.onOutbox({ orderId: order.id, kind: "order.acknowledged" });
    expect(sent).toHaveLength(0);
  });
});

describe("re-alerts until I'm coming (decision 35)", () => {
  it("each re-alert is a reminder push with its own number, and books the next", async () => {
    const { order } = await readyOrder();
    await jobs.onRealert({ orderId: order.id, cycle: 1, seq: 1 });
    await jobs.onRealert({ orderId: order.id, cycle: 1, seq: 2 });
    expect(sent.map((s) => s.payload.kind)).toEqual(["reminder", "reminder"]);
    expect((await notes(order.id)).map((n) => n.seq).sort()).toEqual([1, 2]);
    expect(scheduled.map((s) => s.data.seq)).toEqual([2, 3]);
  });

  it("a re-alert job run twice sends once", async () => {
    const { order } = await readyOrder();
    await jobs.onRealert({ orderId: order.id, cycle: 1, seq: 4 });
    await jobs.onRealert({ orderId: order.id, cycle: 1, seq: 4 });
    expect(sent).toHaveLength(1);
  });

  it("stops at once after I'm coming: nothing sent, nothing booked", async () => {
    const { order } = await readyOrder();
    await applyOrderTransition(db, order.id, (s) =>
      acknowledge(s, new Date(), { kind: "customer" }),
    );
    expect((await jobs.onRealert({ orderId: order.id, cycle: 1, seq: 1 })).result).toBe("stale");
    expect(sent).toHaveLength(0);
    expect(scheduled).toHaveLength(0);
  });

  it("stops after the last re-alert", async () => {
    const { order } = await readyOrder();
    await jobs.onRealert({ orderId: order.id, cycle: 1, seq: MAX_REALERTS });
    expect(sent).toHaveLength(1);
    expect(scheduled).toHaveLength(0);
  });

  it("a re-alert from an old cycle is stale after a recall and a new READY", async () => {
    const { order } = await readyOrder();
    await applyOrderTransition(db, order.id, (s) => recall(s, new Date(), staff));
    await applyOrderTransition(db, order.id, (s) =>
      requestReady(s, new Date(Date.now() - 10_000), staff),
    );
    await applyOrderTransition(db, order.id, (s) => commitReady(s, new Date(), system));
    expect((await jobs.onRealert({ orderId: order.id, cycle: 1, seq: 3 })).result).toBe("stale");
    expect(sent).toHaveLength(0);
  });
});

describe("recall and cancel", () => {
  it("the recall correction goes only to phones that were told READY in that cycle", async () => {
    const { order, subs } = await readyOrder(1);
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    const late = await phone(order.id); // subscribed after READY was sent
    sent = [];
    await applyOrderTransition(db, order.id, (s) => recall(s, new Date(), staff));
    await jobs.onOutbox({ orderId: order.id, kind: "order.recalled" });
    expect(sent.map((s) => s.endpoint)).toEqual([subs[0]?.endpoint]);
    expect(sent.map((s) => s.endpoint)).not.toContain(late.endpoint);
    expect(sent[0]?.payload).toMatchObject({ kind: "correction" });
    expect(sent[0]?.payload.coming).toBeUndefined();
  });

  it("cancelled reaches every phone", async () => {
    const order = await newOrder(db);
    await counterCode(order.branchId);
    await phone(order.id);
    await applyOrderTransition(db, order.id, (s) =>
      cancel(s, new Date(), staff, { confirmed: true, reason: "other" }),
    );
    await jobs.onOutbox({ orderId: order.id, kind: "order.cancelled" });
    expect(sent.map((s) => s.payload.kind)).toEqual(["cancelled"]);
  });
});

describe("failures", () => {
  it("410 Gone revokes the subscription: it is never tried again", async () => {
    const { order, subs } = await readyOrder();
    refuse.set(subs[0]?.endpoint as string, 410);
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    const [note] = await notes(order.id);
    expect(note).toMatchObject({ status: "failed", error: "http_410" });
    const [sub] = await db
      .select()
      .from(schema.subscriptions)
      .where(eq(schema.subscriptions.id, subs[0]?.id as string));
    expect(sub?.revokedAt).not.toBeNull();
    refuse.clear();
    await jobs.onRealert({ orderId: order.id, cycle: 1, seq: 1 });
    expect(sent).toHaveLength(0);
  });

  it("a network failure is recorded as failed with a code only, and the phone stays", async () => {
    const { order, subs } = await readyOrder();
    refuse.set(subs[0]?.endpoint as string, null);
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    const [note] = await notes(order.id);
    expect(note).toMatchObject({ status: "failed", error: "network" });
    const [sub] = await db
      .select()
      .from(schema.subscriptions)
      .where(eq(schema.subscriptions.id, subs[0]?.id as string));
    expect(sub?.revokedAt).toBeNull();
  });

  it("a subscription sealed with another key fails cleanly, without sending", async () => {
    const order = await newOrder(db);
    await counterCode(order.branchId);
    await db.insert(schema.subscriptions).values({
      orderId: order.id,
      channel: "webpush",
      locale: "en",
      endpointEncrypted: sealSecret(secretKey(randomBytes(32).toString("base64url")), "{}"),
    });
    await applyOrderTransition(db, order.id, (s) =>
      requestReady(s, new Date(Date.now() - 10_000), staff),
    );
    await applyOrderTransition(db, order.id, (s) => commitReady(s, new Date(), system));
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    expect(sent).toHaveLength(0);
    expect((await notes(order.id))[0]).toMatchObject({
      status: "failed",
      error: "unreadable_subscription",
    });
  });
});

export type { Database };
