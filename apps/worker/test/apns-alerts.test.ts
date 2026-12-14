// READY alerts reach the App Clip through APNs (Task 20a): the same alerts, records, retries
// and stale checks as web push, with Apple's service as the transport. A fake APNs and a fake
// web push service stand in.
import { randomBytes } from "node:crypto";
import { applyOrderTransition, eq, schema, sealSecret, secretKey } from "@ordorago/db";
import { acknowledge, cancel, commitReady, recall, requestReady } from "@ordorago/shared/orders";
import { REALERT_EVERY_MS } from "@ordorago/shared/push";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { ApnsSendError, type ApnsMessage, type ApnsSend } from "../src/apns.ts";
import { createLogger } from "../src/log.ts";
import {
  createPushAlerts,
  createPushJobs,
  PushRetryLater,
  type PushAlertJob,
  type PushSend,
} from "../src/push.ts";
import { newOrder, openDb, staff, system } from "./helpers.ts";

const { db, close } = openDb();
afterAll(async () => {
  await close();
});

const key = secretKey(randomBytes(32).toString("base64url"));
const log = createLogger(() => undefined);

let toClips: { deviceToken: string; message: ApnsMessage }[];
let toBrowsers: string[];
/** Device token → what APNs answers: [status, reason], or null for no answer. */
let refuse: Map<string, [number, string] | null>;
const apns: ApnsSend = async (deviceToken, message) => {
  if (refuse.has(deviceToken)) {
    const answer = refuse.get(deviceToken);
    throw new ApnsSendError(answer?.[0] ?? null, answer?.[1] ?? null);
  }
  toClips.push({ deviceToken, message });
};
const webPush: PushSend = async (target) => {
  toBrowsers.push(target.endpoint);
};
let scheduled: { data: PushAlertJob; delayMs: number }[];
const alerts = createPushAlerts(db, { key, send: webPush, apns, log });
const jobs = createPushJobs(db, alerts, async (data, delayMs) => {
  scheduled.push({ data, delayMs });
});
// The same worker with APNs not configured
const noApns = createPushJobs(
  db,
  createPushAlerts(db, { key, send: webPush, log }),
  async () => {},
);

async function drain() {
  const due = scheduled.filter((s) => s.delayMs === 0);
  scheduled = scheduled.filter((s) => s.delayMs !== 0);
  for (const { data } of due) await jobs.run(data);
}

beforeEach(() => {
  toClips = [];
  toBrowsers = [];
  refuse = new Map();
  scheduled = [];
});

async function counterCode(branchId: string) {
  const shortCode = randomBytes(4).toString("hex");
  await db
    .insert(schema.qrCodes)
    .values({ branchId, kind: "counter", shortCode })
    .onConflictDoNothing();
  const [qr] = await db.select().from(schema.qrCodes).where(eq(schema.qrCodes.branchId, branchId));
  return qr?.shortCode as string;
}

async function clip(orderId: string, locale = "en", app?: "full") {
  const deviceToken = randomBytes(32).toString("hex");
  const [row] = await db
    .insert(schema.subscriptions)
    .values({
      orderId,
      channel: "appclip",
      locale,
      endpointEncrypted: sealSecret(key, JSON.stringify({ deviceToken, ...(app ? { app } : {}) })),
    })
    .returning();
  return { deviceToken, id: (row as { id: string }).id };
}

async function browser(orderId: string) {
  const endpoint = `https://fcm.googleapis.com/fcm/send/${randomBytes(8).toString("hex")}`;
  await db.insert(schema.subscriptions).values({
    orderId,
    channel: "webpush",
    locale: "en",
    endpointEncrypted: sealSecret(
      key,
      JSON.stringify({ endpoint, keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) } }),
    ),
  });
  return endpoint;
}

async function makeReady(orderId: string) {
  await applyOrderTransition(db, orderId, (s) =>
    requestReady(s, new Date(Date.now() - 10_000), staff),
  );
  await applyOrderTransition(db, orderId, (s) => commitReady(s, new Date(), system));
}

async function readyOrder(locale = "en") {
  const order = await newOrder(db);
  const code = await counterCode(order.branchId);
  const phone = await clip(order.id, locale);
  await makeReady(order.id);
  return { order, code, phone };
}

const notes = (orderId: string) =>
  db.select().from(schema.notifications).where(eq(schema.notifications.orderId, orderId));
const subscription = async (id: string) =>
  (await db.select().from(schema.subscriptions).where(eq(schema.subscriptions.id, id)))[0];

describe("READY on an App Clip", () => {
  it("an alert in the App Clip's language, with the number, the branch code and Apple's priority", async () => {
    const { order, code, phone } = await readyOrder("lt");
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    await drain();
    expect(toClips).toHaveLength(1);
    const [sent] = toClips;
    expect(sent?.deviceToken).toBe(phone.deviceToken);
    expect(sent?.message).toMatchObject({
      pushType: "alert",
      priority: 10,
      ttlSeconds: 900,
      data: { kind: "ready", code },
    });
    expect(sent?.message.title).toContain(order.number);
    expect(sent?.message.collapseId.length).toBeLessThanOrEqual(64);
    const [note] = await notes(order.id);
    expect(note).toMatchObject({ channel: "appclip", status: "provider_accepted", kind: "ready" });
  });

  it("READY rings through Focus on the full app only; the App Clip's stays active", async () => {
    const order = await newOrder(db);
    await counterCode(order.branchId);
    const app = await clip(order.id, "en", "full");
    const appClip = await clip(order.id);
    await makeReady(order.id);
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    await drain();
    const to = (t: string) => toClips.find((s) => s.deviceToken === t)?.message;
    expect(to(app.deviceToken)).toMatchObject({ app: "full", interruptionLevel: "time-sensitive" });
    expect(to(appClip.deviceToken)).toMatchObject({ app: "clip", interruptionLevel: "active" });
  });

  it("READY and its reminders play the long ring on both apps; other alerts the default sound", async () => {
    const order = await newOrder(db);
    await counterCode(order.branchId);
    const app = await clip(order.id, "en", "full");
    const appClip = await clip(order.id);
    await makeReady(order.id);
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    await drain();
    const cycle =
      (await db.select().from(schema.orders).where(eq(schema.orders.id, order.id)))[0]
        ?.readyCycle ?? 1;
    await alerts.alert(order.id, "reminder", cycle, 1);
    const ready = toClips.filter((s) => s.message.data?.kind === "ready");
    const reminders = toClips.filter((s) => s.message.data?.kind === "reminder");
    expect(ready.map((s) => s.deviceToken).sort()).toEqual(
      [app.deviceToken, appClip.deviceToken].sort(),
    );
    expect(reminders).toHaveLength(2);
    for (const sent of [...ready, ...reminders]) expect(sent.message.sound).toBe("ready.caf");
  });

  it("cancelled is never Time Sensitive, even on the full app", async () => {
    const order = await newOrder(db);
    await counterCode(order.branchId);
    const app = await clip(order.id, "en", "full");
    await applyOrderTransition(db, order.id, (s) =>
      cancel(s, new Date(), staff, { confirmed: true, reason: "out_of_stock" }),
    );
    await jobs.onOutbox({ orderId: order.id, kind: "order.cancelled" });
    await drain();
    const sent = toClips.find((s) => s.deviceToken === app.deviceToken)?.message;
    expect(sent).toMatchObject({ app: "full", interruptionLevel: "active" });
  });

  it("a web push phone and an App Clip on the same order are both alerted, each once", async () => {
    const order = await newOrder(db);
    await counterCode(order.branchId);
    const phone = await clip(order.id);
    const endpoint = await browser(order.id);
    await makeReady(order.id);
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    await drain();
    // The outbox row replayed: nothing twice (rule 3)
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    await drain();
    expect(toClips.map((s) => s.deviceToken)).toEqual([phone.deviceToken]);
    expect(toBrowsers).toEqual([endpoint]);
    expect((await notes(order.id)).map((n) => n.channel).sort()).toEqual(["appclip", "webpush"]);
  });

  it("re-alerts every 10 s until I'm coming, then nothing", async () => {
    const { order } = await readyOrder();
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    await drain();
    expect(scheduled[0]).toMatchObject({ delayMs: REALERT_EVERY_MS, data: { seq: 1 } });
    await jobs.run({ orderId: order.id, kind: "reminder", cycle: 1, seq: 1 });
    expect(toClips.map((s) => s.message.data?.kind)).toEqual(["ready", "reminder"]);
    await applyOrderTransition(db, order.id, (s) =>
      acknowledge(s, new Date(), { kind: "customer" }),
    );
    await jobs.run({ orderId: order.id, kind: "reminder", cycle: 1, seq: 2 });
    expect(toClips).toHaveLength(2);
  });

  it("the recall correction and cancelled reach the App Clip", async () => {
    const { order } = await readyOrder();
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    await drain();
    await applyOrderTransition(db, order.id, (s) => recall(s, new Date(), staff));
    await jobs.onOutbox({ orderId: order.id, kind: "order.recalled" });
    await drain();
    await applyOrderTransition(db, order.id, (s) =>
      cancel(s, new Date(), staff, { confirmed: true, reason: "other" }),
    );
    await jobs.onOutbox({ orderId: order.id, kind: "order.cancelled" });
    await drain();
    expect(toClips.map((s) => s.message.data?.kind)).toEqual(["ready", "correction", "cancelled"]);
  });
});

describe("APNs failures", () => {
  it.each<[number, string]>([
    [410, "Unregistered"],
    [400, "BadDeviceToken"],
    [400, "DeviceTokenNotForTopic"],
  ])("%i %s: the App Clip is revoked and its token cleared (rule 4)", async (status, reason) => {
    const { order, phone } = await readyOrder();
    refuse.set(phone.deviceToken, [status, reason]);
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    await drain();
    const [note] = await notes(order.id);
    expect(note).toMatchObject({ status: "failed", error: `http_${status}` });
    const sub = await subscription(phone.id);
    expect(sub?.revokedAt).not.toBeNull();
    expect(sub?.endpointEncrypted).toBeNull();
  });

  it("another 400 (our own message) keeps the App Clip", async () => {
    const { order, phone } = await readyOrder();
    refuse.set(phone.deviceToken, [400, "BadCollapseId"]);
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    await drain();
    expect((await subscription(phone.id))?.revokedAt).toBeNull();
  });

  it("a 503 or no answer is tried again, as for web push", async () => {
    const { order, phone } = await readyOrder();
    refuse.set(phone.deviceToken, [503, "ServiceUnavailable"]);
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    await expect(drain()).rejects.toBeInstanceOf(PushRetryLater);
    refuse.set(phone.deviceToken, null);
    await expect(
      jobs.run({ orderId: order.id, kind: "ready", cycle: 1, seq: 0 }),
    ).rejects.toBeInstanceOf(PushRetryLater);
    refuse.clear();
    await jobs.run({ orderId: order.id, kind: "ready", cycle: 1, seq: 0 });
    expect(toClips).toHaveLength(1);
    expect((await notes(order.id)).map((n) => n.attempt).sort()).toEqual([1, 2, 3]);
  });

  it("with APNs not configured, the App Clip is marked failed once and web push still goes", async () => {
    const order = await newOrder(db);
    await counterCode(order.branchId);
    await clip(order.id);
    const endpoint = await browser(order.id);
    await makeReady(order.id);
    await noApns.run({ orderId: order.id, kind: "ready", cycle: 1, seq: 0 });
    await noApns.run({ orderId: order.id, kind: "ready", cycle: 1, seq: 0 });
    expect(toBrowsers).toEqual([endpoint]);
    const failed = (await notes(order.id)).filter((n) => n.channel === "appclip");
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ status: "failed", error: "apns_off" });
  });
});

describe("verifying a new App Clip (a background push)", () => {
  async function newClip() {
    const order = await newOrder(db);
    await counterCode(order.branchId);
    return { order, ...(await clip(order.id, "fr")) };
  }

  it("accepted by APNs: verified, with a silent background push", async () => {
    const { id, deviceToken } = await newClip();
    expect(await jobs.verify(id)).toBe("verified");
    expect(toClips).toHaveLength(1);
    expect(toClips[0]).toMatchObject({
      deviceToken,
      message: { pushType: "background", priority: 5 },
    });
    expect((await subscription(id))?.verifiedAt).not.toBeNull();
  });

  it.each<[number, string]>([
    [400, "BadDeviceToken"],
    [410, "Unregistered"],
  ])("refused for good (%i %s, a made-up token): deleted", async (status, reason) => {
    const { id, deviceToken } = await newClip();
    refuse.set(deviceToken, [status, reason]);
    expect(await jobs.verify(id)).toBe("rejected");
    expect(await subscription(id)).toBeUndefined();
  });

  it("403 means our own key is wrong: the App Clip is kept", async () => {
    const { id, deviceToken } = await newClip();
    refuse.set(deviceToken, [403, "InvalidProviderToken"]);
    expect(await jobs.verify(id)).toBe("not_verified");
    expect(await subscription(id)).toBeDefined();
  });

  it("a temporary failure asks the queue to try again", async () => {
    const { id, deviceToken } = await newClip();
    refuse.set(deviceToken, [503, "ServiceUnavailable"]);
    await expect(jobs.verify(id)).rejects.toBeInstanceOf(PushRetryLater);
  });

  it("with APNs not configured, nothing is sent and the App Clip stays unverified", async () => {
    const { id } = await newClip();
    expect(await noApns.verify(id)).toBe("not_verified");
    expect(toClips).toHaveLength(0);
    expect((await subscription(id))?.verifiedAt).toBeNull();
  });
});
