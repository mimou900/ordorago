// Web push alerts (Task 15): READY, re-alerts every 5 s until "I'm coming", the recall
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
  sql,
} from "@ordorago/db";
import { acknowledge, cancel, commitReady, recall, requestReady } from "@ordorago/shared/orders";
import { MAX_REALERTS, REALERT_EVERY_MS, pushPayloadSchema } from "@ordorago/shared/push";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createLogger } from "../src/log.ts";
import {
  PushSendError,
  createPushAlerts,
  createPushJobs,
  PushRetryLater,
  type PushAlertJob,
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
let scheduled: { data: PushAlertJob; delayMs: number }[];
const alerts = createPushAlerts(db, { key, send, log });
const jobs = createPushJobs(db, alerts, async (data, delayMs) => {
  scheduled.push({ data, delayMs });
});

/** Runs the queued jobs that are due now (delay 0), as the queue would; returns them. */
async function drain() {
  const due = scheduled.filter((s) => s.delayMs === 0);
  scheduled = scheduled.filter((s) => s.delayMs !== 0);
  for (const { data } of due) await jobs.run(data);
  return due.map((d) => d.data);
}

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
    await drain();
    expect(sent.map((s) => s.endpoint).sort()).toEqual(subs.map((s) => s.endpoint).sort());
    expect(sent[0]?.payload).toMatchObject({ kind: "ready", coming: "Jau einu" });
    expect(sent[0]?.payload.title).toContain(order.number);
    const rows = await notes(order.id);
    expect(rows).toHaveLength(2);
    expect(
      rows.every((r) => r.status === "provider_accepted" && r.kind === "ready" && r.seq === 0),
    ).toBe(true);
  });

  it("books the first re-alert 5 seconds later", async () => {
    const { order } = await readyOrder();
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    await drain();
    expect(scheduled).toEqual([
      {
        data: { orderId: order.id, kind: "reminder", cycle: 1, seq: 1 },
        delayMs: REALERT_EVERY_MS,
      },
    ]);
  });

  it("a replayed outbox row sends nothing twice (rule 3)", async () => {
    const { order } = await readyOrder();
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    await drain();
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    await drain();
    expect(sent).toHaveLength(1);
    expect(await notes(order.id)).toHaveLength(1);
  });

  it("ignores rows that are not alerts", async () => {
    const { order } = await readyOrder();
    await jobs.onOutbox({ orderId: order.id, kind: "order.acknowledged" });
    await drain();
    expect(sent).toHaveLength(0);
  });
});

describe("sends run in their own jobs, outside the outbox (security review)", () => {
  it("an outbox row only queues the alert; nothing is sent until the job runs", async () => {
    const { order } = await readyOrder();
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    expect(sent).toHaveLength(0);
    expect(scheduled).toEqual([
      { data: { orderId: order.id, kind: "ready", cycle: 1, seq: 0 }, delayMs: 0 },
    ]);
    await drain();
    expect(sent).toHaveLength(1);
  });
});

describe("re-alerts until I'm coming (decision 35)", () => {
  it("each re-alert is a reminder push with its own number, and books the next", async () => {
    const { order } = await readyOrder();
    await jobs.run({ orderId: order.id, kind: "reminder", cycle: 1, seq: 1 });
    await jobs.run({ orderId: order.id, kind: "reminder", cycle: 1, seq: 2 });
    expect(sent.map((s) => s.payload.kind)).toEqual(["reminder", "reminder"]);
    expect((await notes(order.id)).map((n) => n.seq).sort()).toEqual([1, 2]);
    expect(scheduled.map((s) => s.data.seq)).toEqual([2, 3]);
  });

  it("a re-alert job run twice sends once", async () => {
    const { order } = await readyOrder();
    await jobs.run({ orderId: order.id, kind: "reminder", cycle: 1, seq: 4 });
    await jobs.run({ orderId: order.id, kind: "reminder", cycle: 1, seq: 4 });
    expect(sent).toHaveLength(1);
  });

  it("stops at once after I'm coming: nothing sent, nothing booked", async () => {
    const { order } = await readyOrder();
    await applyOrderTransition(db, order.id, (s) =>
      acknowledge(s, new Date(), { kind: "customer" }),
    );
    expect((await jobs.run({ orderId: order.id, kind: "reminder", cycle: 1, seq: 1 })).result).toBe(
      "stale",
    );
    expect(sent).toHaveLength(0);
    expect(scheduled).toHaveLength(0);
  });

  it("stops after the last re-alert", async () => {
    const { order } = await readyOrder();
    await jobs.run({ orderId: order.id, kind: "reminder", cycle: 1, seq: MAX_REALERTS });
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
    expect((await jobs.run({ orderId: order.id, kind: "reminder", cycle: 1, seq: 3 })).result).toBe(
      "stale",
    );
    expect(sent).toHaveLength(0);
  });
});

describe("recall and cancel", () => {
  it("the recall correction goes only to phones that were told READY in that cycle", async () => {
    const { order, subs } = await readyOrder(1);
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    await drain();
    const late = await phone(order.id); // subscribed after READY was sent
    sent = [];
    await applyOrderTransition(db, order.id, (s) => recall(s, new Date(), staff));
    await jobs.onOutbox({ orderId: order.id, kind: "order.recalled" });
    await drain();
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
    await drain();
    expect(sent.map((s) => s.payload.kind)).toEqual(["cancelled"]);
  });
});

describe("failures", () => {
  it("a claim left at requested by a crash is taken over after 30 s, never sooner", async () => {
    const { order, subs } = await readyOrder();
    const claim = {
      orderId: order.id,
      subscriptionId: subs[0]?.id as string,
      channel: "webpush" as const,
      kind: "ready" as const,
      cycle: 1,
      seq: 0,
      attempt: 1,
      status: "requested" as const,
    };
    const [stuck] = await db.insert(schema.notifications).values(claim).returning();
    // Just claimed by another worker: left alone
    await jobs.run({ orderId: order.id, kind: "ready", cycle: 1, seq: 0 });
    expect(sent).toHaveLength(0);
    // Abandoned: taken over and sent
    await db
      .update(schema.notifications)
      .set({ updatedAt: new Date(Date.now() - 60_000) })
      .where(eq(schema.notifications.id, (stuck as { id: string }).id));
    await jobs.run({ orderId: order.id, kind: "ready", cycle: 1, seq: 0 });
    expect(sent).toHaveLength(1);
    expect((await notes(order.id))[0]).toMatchObject({ status: "provider_accepted", attempt: 1 });
  });

  it("a push that arrived is never sent again when only its record failed", async () => {
    const { order } = await readyOrder();
    const job: PushAlertJob = { orderId: order.id, kind: "ready", cycle: 1, seq: 0 };
    await db.execute(sql`
      create function refuse_accepted() returns trigger language plpgsql as $$
      begin raise exception 'database hiccup'; end $$`);
    await db.execute(sql`
      create trigger refuse_accepted before update on notifications
      for each row when (new.status = 'provider_accepted') execute function refuse_accepted()`);
    try {
      await expect(jobs.run(job)).rejects.not.toBeInstanceOf(PushRetryLater);
    } finally {
      await db.execute(sql`drop function refuse_accepted cascade`);
    }
    expect((await notes(order.id)).map((r) => r.status)).toEqual(["requested"]);
    await jobs.run(job); // the queue's retry
    expect(sent).toHaveLength(1);
    expect(scheduled).toHaveLength(1); // and the re-alerts go on
  });

  it("a temporary failure (500) is tried again as the next attempt, up to 3", async () => {
    const { order, subs } = await readyOrder();
    const job: PushAlertJob = { orderId: order.id, kind: "ready", cycle: 1, seq: 0 };
    refuse.set(subs[0]?.endpoint as string, 500);
    await expect(jobs.run(job)).rejects.toBeInstanceOf(PushRetryLater);
    refuse.clear();
    await jobs.run(job); // the queue's retry
    const rows = (await notes(order.id)).sort((a, b) => a.attempt - b.attempt);
    expect(rows.map((r) => [r.attempt, r.status, r.error])).toEqual([
      [1, "failed", "http_500"],
      [2, "provider_accepted", null],
    ]);
    expect(sent).toHaveLength(1);
  });

  it("after 3 temporary failures it stops asking for retries", async () => {
    const { order, subs } = await readyOrder();
    const job: PushAlertJob = { orderId: order.id, kind: "ready", cycle: 1, seq: 0 };
    refuse.set(subs[0]?.endpoint as string, 503);
    await expect(jobs.run(job)).rejects.toBeInstanceOf(PushRetryLater);
    await expect(jobs.run(job)).rejects.toBeInstanceOf(PushRetryLater);
    await expect(jobs.run(job)).resolves.toMatchObject({ result: "done", retry: 0 });
    expect(await notes(order.id)).toHaveLength(3);
  });

  it("a failing READY still books the first re-alert (the chain never stops)", async () => {
    const { order, subs } = await readyOrder();
    refuse.set(subs[0]?.endpoint as string, 500);
    await jobs.run({ orderId: order.id, kind: "ready", cycle: 1, seq: 0 }).catch(() => undefined);
    expect(scheduled.map((s) => s.data)).toEqual([
      { orderId: order.id, kind: "reminder", cycle: 1, seq: 1 },
    ]);
  });

  it("410 Gone revokes the subscription: it is never tried again", async () => {
    const { order, subs } = await readyOrder();
    refuse.set(subs[0]?.endpoint as string, 410);
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    await drain();
    const [note] = await notes(order.id);
    expect(note).toMatchObject({ status: "failed", error: "http_410" });
    const [sub] = await db
      .select()
      .from(schema.subscriptions)
      .where(eq(schema.subscriptions.id, subs[0]?.id as string));
    expect(sub?.revokedAt).not.toBeNull();
    expect(sub?.endpointEncrypted).toBeNull(); // nothing kept of a dead phone (rule 4)
    refuse.clear();
    await jobs.run({ orderId: order.id, kind: "reminder", cycle: 1, seq: 1 });
    expect(sent).toHaveLength(0);
  });

  it("a network failure is recorded as failed with a code only, asks for a retry, and the phone stays", async () => {
    const { order, subs } = await readyOrder();
    refuse.set(subs[0]?.endpoint as string, null);
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    await expect(drain()).rejects.toBeInstanceOf(PushRetryLater);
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
    await drain();
    expect(sent).toHaveLength(0);
    expect((await notes(order.id))[0]).toMatchObject({
      status: "failed",
      error: "unreadable_subscription",
    });
  });
});

export type { Database };

describe("verifying a new subscription (a first, quiet push)", () => {
  async function newPhone() {
    const order = await newOrder(db);
    await counterCode(order.branchId);
    const p = await phone(order.id, "fr");
    return { order, ...p };
  }
  const row = async (id: string) =>
    (await db.select().from(schema.subscriptions).where(eq(schema.subscriptions.id, id)))[0];

  it("accepted by the push service: verified, after a quiet 'alerts are on' push in its language", async () => {
    const { order, id, endpoint } = await newPhone();
    expect(await jobs.verify(id)).toBe("verified");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.endpoint).toBe(endpoint);
    expect(sent[0]?.payload).toMatchObject({ kind: "subscribed" });
    expect(sent[0]?.payload.title).toContain(order.number);
    expect(sent[0]?.payload.coming).toBeUndefined();
    expect((await row(id))?.verifiedAt).not.toBeNull();
  });

  it.each([400, 404, 410])(
    "refused for good (%i, a made-up subscription): deleted",
    async (status) => {
      const { id, endpoint } = await newPhone();
      refuse.set(endpoint, status);
      expect(await jobs.verify(id)).toBe("rejected");
      expect(await row(id)).toBeUndefined();
    },
  );

  it.each([401, 403])(
    "%i means our own keys are wrong: the phone is kept, nothing deleted",
    async (status) => {
      const { id, endpoint } = await newPhone();
      refuse.set(endpoint, status);
      expect(await jobs.verify(id)).toBe("not_verified");
      expect((await row(id))?.verifiedAt).toBeNull();
    },
  );

  it("a temporary failure asks the queue to try again", async () => {
    const { id, endpoint } = await newPhone();
    refuse.set(endpoint, 503);
    await expect(jobs.verify(id)).rejects.toBeInstanceOf(PushRetryLater);
    refuse.clear();
    expect(await jobs.verify(id)).toBe("verified");
  });

  it("already verified, revoked or gone: nothing is sent", async () => {
    const { id } = await newPhone();
    await jobs.verify(id);
    sent = [];
    expect(await jobs.verify(id)).toBe("skipped");
    await db.delete(schema.subscriptions).where(eq(schema.subscriptions.id, id));
    expect(await jobs.verify(id)).toBe("skipped");
    expect(sent).toHaveLength(0);
  });

  it("unverified phones still get READY: verification protects the slots, not delivery", async () => {
    const { order, subs } = await readyOrder();
    await jobs.onOutbox({ orderId: order.id, kind: "order.ready" });
    await drain();
    expect(sent.map((s) => s.endpoint)).toEqual([subs[0]?.endpoint]);
  });
});

describe("verification never gets in READY's way (security review notes)", () => {
  it("a phone joining a READY order is verified too (its own topic and tag keep READY safe)", async () => {
    const { subs } = await readyOrder();
    expect(await jobs.verify(subs[0]?.id as string)).toBe("verified");
  });

  it("a closed order is not verified", async () => {
    const order = await newOrder(db);
    await counterCode(order.branchId);
    const p = await phone(order.id);
    await applyOrderTransition(db, order.id, (s) =>
      cancel(s, new Date(), staff, { confirmed: true, reason: "other" }),
    );
    expect(await jobs.verify(p.id)).toBe("skipped");
    expect(sent).toHaveLength(0);
  });

  it("the confirmation has its own push topic, so it never replaces a waiting READY", async () => {
    const topics: string[] = [];
    const spy = createPushJobs(
      db,
      createPushAlerts(db, {
        key,
        send: async (_t, _p, o) => void topics.push(o.topic),
        log,
      }),
      async () => undefined,
    );
    const order = await newOrder(db);
    await counterCode(order.branchId);
    const p = await phone(order.id);
    await spy.verify(p.id);
    await applyOrderTransition(db, order.id, (s) =>
      requestReady(s, new Date(Date.now() - 10_000), staff),
    );
    await applyOrderTransition(db, order.id, (s) => commitReady(s, new Date(), system));
    await spy.run({ orderId: order.id, kind: "ready", cycle: 1, seq: 0 });
    expect(topics).toHaveLength(2);
    expect(topics[0]).not.toBe(topics[1]);
    for (const t of topics) expect(t.length).toBeLessThanOrEqual(32);
  });
});
