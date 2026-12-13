// The App Clip's order card (Live Activity, Task 20b): every state change pushes the order's
// current state to the card, through APNs, with the same records, claims and retries as the
// alerts (rules 2 and 3). The card never rings: READY rings once, through the App Clip alert.
// A fake APNs stands in.
import { randomBytes } from "node:crypto";
import { applyOrderTransition, eq, schema, sealSecret, secretKey } from "@ordorago/db";
import {
  acknowledge,
  cancel,
  COLLECTED_UNDO_WINDOW_MS,
  collect,
  commitReady,
  requestReady,
  undoCollect,
} from "@ordorago/shared/orders";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { ApnsSendError, type ApnsMessage, type ApnsSend } from "../src/apns.ts";
import { createLogger } from "../src/log.ts";
import {
  createPushAlerts,
  createPushJobs,
  PushRetryLater,
  type PushCardJob,
  type PushSend,
} from "../src/push.ts";
import { newOrder, openDb, staff, system } from "./helpers.ts";

const { db, close } = openDb();
afterAll(async () => {
  await close();
});

const key = secretKey(randomBytes(32).toString("base64url"));
const log = createLogger(() => undefined);

let toApns: { token: string; message: ApnsMessage }[];
let refuse: Map<string, [number, string] | null>;
const apns: ApnsSend = async (token, message) => {
  if (refuse.has(token)) {
    const answer = refuse.get(token);
    throw new ApnsSendError(answer?.[0] ?? null, answer?.[1] ?? null);
  }
  toApns.push({ token, message });
};
const webPush: PushSend = async () => {};
let cards: { data: PushCardJob; delayMs: number }[];
const jobs = createPushJobs(
  db,
  createPushAlerts(db, { key, send: webPush, apns, log }),
  async () => {},
  async (data, delayMs) => {
    cards.push({ data, delayMs });
  },
);

beforeEach(() => {
  toApns = [];
  refuse = new Map();
  cards = [];
});

/** Runs the card jobs due now, as the queue would. */
async function drain() {
  const due = cards.filter((c) => c.delayMs === 0);
  cards = cards.filter((c) => c.delayMs !== 0);
  for (const { data } of due) await jobs.card(data);
}

async function counterCode(branchId: string) {
  await db
    .insert(schema.qrCodes)
    .values({ branchId, kind: "counter", shortCode: randomBytes(4).toString("hex") })
    .onConflictDoNothing();
}

async function card(orderId: string) {
  const pushToken = randomBytes(40).toString("hex");
  const [row] = await db
    .insert(schema.subscriptions)
    .values({
      orderId,
      channel: "liveactivity",
      locale: "en",
      endpointEncrypted: sealSecret(key, JSON.stringify({ pushToken })),
    })
    .returning();
  return { pushToken, id: (row as { id: string }).id };
}

/** Applies a transition and hands its outbox row to the worker, as the outbox reader does. */
async function change(orderId: string, step: Parameters<typeof applyOrderTransition>[2]) {
  const result = await applyOrderTransition(db, orderId, step);
  expect(result.ok).toBe(true);
  const rows = await db
    .select()
    .from(schema.outbox)
    .where(eq(schema.outbox.orderId, orderId))
    .orderBy(schema.outbox.id);
  const last = rows.at(-1) as typeof schema.outbox.$inferSelect;
  await jobs.onOutbox(last);
  return last;
}

async function openOrder() {
  const order = await newOrder(db);
  await counterCode(order.branchId);
  const phone = await card(order.id);
  return { order, phone };
}

async function ready(orderId: string) {
  await applyOrderTransition(db, orderId, (s) =>
    requestReady(s, new Date(Date.now() - 10_000), staff),
  );
  return change(orderId, (s) => commitReady(s, new Date(), system));
}

const notes = (orderId: string) =>
  db.select().from(schema.notifications).where(eq(schema.notifications.orderId, orderId));
const subscription = async (id: string) =>
  (await db.select().from(schema.subscriptions).where(eq(schema.subscriptions.id, id)))[0];

describe("the order card follows the order", () => {
  it("READY: the card turns READY at once (priority 10), silently, on the card's topic", async () => {
    const { order, phone } = await openOrder();
    await ready(order.id);
    await drain();
    expect(toApns).toHaveLength(1);
    const [sent] = toApns;
    expect(sent?.token).toBe(phone.pushToken);
    expect(sent?.message).toMatchObject({
      pushType: "liveactivity",
      priority: 10,
      liveActivity: {
        event: "update",
        contentState: { status: "READY", acknowledged: false, recalled: false, cancelReason: null },
      },
    });
    expect(sent?.message.title).toBe("");
    const [note] = await notes(order.id);
    expect(note).toMatchObject({
      channel: "liveactivity",
      kind: "update",
      status: "provider_accepted",
    });
  });

  it("the READY alerts themselves never go to the card", async () => {
    const { order } = await openOrder();
    await ready(order.id);
    const [cycle] = await db
      .select({ c: schema.orders.readyCycle })
      .from(schema.orders)
      .where(eq(schema.orders.id, order.id));
    await jobs.run({ orderId: order.id, kind: "ready", cycle: cycle?.c ?? 1, seq: 0 });
    expect(toApns).toHaveLength(0);
  });

  it("I'm coming: an update at normal priority, now on the way", async () => {
    const { order } = await openOrder();
    await ready(order.id);
    await drain();
    await change(order.id, (s) => acknowledge(s, new Date(), { kind: "customer" }));
    await drain();
    expect(toApns[1]?.message).toMatchObject({
      priority: 5,
      liveActivity: { event: "update", contentState: { status: "READY", acknowledged: true } },
    });
  });

  it("a replayed outbox row pushes nothing twice (rule 3)", async () => {
    const { order } = await openOrder();
    const row = await ready(order.id);
    await drain();
    await jobs.onOutbox(row);
    await drain();
    expect(toApns).toHaveLength(1);
    expect(await notes(order.id)).toHaveLength(1);
  });

  it("collected: an update now, and the end only after the 2-minute undo", async () => {
    const { order } = await openOrder();
    await ready(order.id);
    await change(order.id, (s) => collect(s, new Date(), staff));
    await drain();
    expect(toApns.at(-1)?.message.liveActivity).toMatchObject({
      event: "update",
      contentState: { status: "COLLECTED" },
    });
    const end = cards.find((c) => c.data.end);
    expect(end?.delayMs).toBeGreaterThanOrEqual(COLLECTED_UNDO_WINDOW_MS);
    await jobs.card(end?.data as PushCardJob);
    expect(toApns.at(-1)?.message.liveActivity).toMatchObject({
      event: "end",
      contentState: { status: "COLLECTED" },
    });
    expect((await notes(order.id)).map((n) => n.kind).sort()).toEqual(["end", "update", "update"]);
  });

  it("collected then undone: the card is READY again, and the late end does nothing", async () => {
    const { order } = await openOrder();
    await ready(order.id);
    await change(order.id, (s) => collect(s, new Date(), staff));
    await drain();
    await change(order.id, (s) => undoCollect(s, new Date(), staff));
    await drain();
    expect(toApns.at(-1)?.message.liveActivity?.contentState).toMatchObject({ status: "READY" });
    const sent = toApns.length;
    const end = cards.find((c) => c.data.end);
    expect(await jobs.card(end?.data as PushCardJob)).toEqual({ result: "stale" });
    expect(toApns).toHaveLength(sent);
  });

  it("cancelled: the card ends at once with the reason, and stays 15 minutes", async () => {
    const { order } = await openOrder();
    await change(order.id, (s) =>
      cancel(s, new Date(), staff, { confirmed: true, reason: "out_of_stock" }),
    );
    const before = Math.floor(Date.now() / 1000);
    await drain();
    const la = toApns[0]?.message.liveActivity;
    expect(la).toMatchObject({
      event: "end",
      contentState: { status: "CANCELLED", cancelReason: "out_of_stock" },
    });
    expect(la?.dismissalDate).toBeGreaterThanOrEqual(before + 15 * 60);
    expect(toApns[0]?.message.priority).toBe(10);
    const [note] = await notes(order.id);
    expect(note?.kind).toBe("end");
  });
});

describe("card failures", () => {
  it("410: the card's token is revoked and cleared (rule 4)", async () => {
    const { order, phone } = await openOrder();
    refuse.set(phone.pushToken, [410, "Unregistered"]);
    await ready(order.id);
    await drain();
    const sub = await subscription(phone.id);
    expect(sub?.revokedAt).not.toBeNull();
    expect(sub?.endpointEncrypted).toBeNull();
  });

  it("a 503 is tried again as the next attempt", async () => {
    const { order, phone } = await openOrder();
    refuse.set(phone.pushToken, [503, "ServiceUnavailable"]);
    await ready(order.id);
    const job = cards[0]?.data as PushCardJob;
    await expect(jobs.card(job)).rejects.toBeInstanceOf(PushRetryLater);
    refuse.clear();
    await jobs.card(job);
    expect(toApns).toHaveLength(1);
    expect((await notes(order.id)).map((n) => n.attempt).sort()).toEqual([1, 2]);
  });
});

describe("verifying a new card", () => {
  it("accepted: verified with an update showing the order as it is", async () => {
    const { order, phone } = await openOrder();
    expect(await jobs.verify(phone.id)).toBe("verified");
    expect(toApns[0]).toMatchObject({
      token: phone.pushToken,
      message: {
        pushType: "liveactivity",
        priority: 5,
        liveActivity: { event: "update", contentState: { status: "WAITING" } },
      },
    });
    expect((await subscription(phone.id))?.verifiedAt).not.toBeNull();
    expect(await notes(order.id)).toHaveLength(0);
  });
});
