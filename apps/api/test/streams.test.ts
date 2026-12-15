// Live updates over SSE (Blueprint §6, Task 13). Real HTTP streams; the worker's own publisher
// stands in for the outbox reader, publishing each change's outbox row as it would.
import type { AddressInfo } from "node:net";
import { applyOrderTransition, eq, schema } from "@ordorago/db";
import { commitReady } from "@ordorago/shared/orders";
import { createLivePublisher } from "@ordorago/worker/live";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BUSINESS,
  WEB_URL,
  approveOrg,
  buildTestApp,
  freshIp,
  signIn,
  type TestContext,
} from "./helpers.ts";
import { openSse, type SseClient } from "./sse.ts";

const CUSTOMER_KEYS = [
  "acknowledged",
  "branch",
  "cancelReason",
  "number",
  "queuePosition",
  "recalled",
  "since",
  "status",
];

let ctx: TestContext;
let base: string;
let publishOutboxRow: ReturnType<typeof createLivePublisher>;
const open: SseClient[] = [];

beforeAll(async () => {
  // TRUST_PROXY lets each stream come from its own address (X-Forwarded-For), as phones do
  ctx = await buildTestApp({ env: { TRUST_PROXY: "1" }, live: { heartbeatMs: 150 } });
  await ctx.app.listen({ host: "127.0.0.1", port: 0 });
  base = `http://127.0.0.1:${(ctx.app.server.address() as AddressInfo).port}`;
  publishOutboxRow = createLivePublisher(ctx.db, ctx.redis, ctx.prefix);
});
afterAll(async () => {
  for (const s of open) s.close();
  await ctx.close();
});

const unique = () => Math.random().toString(36).slice(2, 10);

function call(
  method: "GET" | "POST",
  url: string,
  options: { cookie?: string; payload?: unknown } = {},
) {
  return ctx.app.inject({
    method,
    url,
    remoteAddress: freshIp(),
    headers: { origin: WEB_URL, ...(options.cookie ? { cookie: options.cookie } : {}) },
    ...(options.payload === undefined ? {} : { payload: options.payload as object }),
  });
}

async function stream(path: string, options: { cookie?: string; ip?: string } = {}) {
  const client = await openSse(`${base}${path}`, {
    "x-forwarded-for": options.ip ?? freshIp(),
    ...(options.cookie ? { cookie: options.cookie } : {}),
  });
  open.push(client);
  return client;
}
const customerStream = (token: string) => stream(`/v1/public/orders/${token}/stream`);

let staffCookie: string;
let branchId: string;
let code: string;

async function makeBranch(cookie: string) {
  const org = (
    await call("POST", "/v1/organizations", {
      cookie,
      payload: { ...BUSINESS, name: "Kepykla", country: "lt" },
    })
  ).json();
  await approveOrg(ctx, org.id);
  const branch = (
    await call("POST", `/v1/organizations/${org.id}/branches`, {
      cookie,
      payload: {
        name: "Vilnius Old Town",
        slug: `vilnius-${unique()}`,
        timezone: "Europe/Vilnius",
        defaultLocale: "lt",
        pickupText: "Atsiimkite prie prekystalio",
        settings: { languages: ["lt", "en"], numberFormat: { kind: "range", min: 1, max: 999 } },
      },
    })
  ).json();
  return branch.id as string;
}

beforeAll(async () => {
  staffCookie = (await signIn(ctx, `owner-${unique()}@example.com`)).cookie;
  branchId = await makeBranch(staffCookie);
  const [qr] = await ctx.db
    .select()
    .from(schema.qrCodes)
    .where(eq(schema.qrCodes.branchId, branchId));
  code = qr?.shortCode ?? "";
});

let nextNumber = 100;
async function connect() {
  const res = await call("POST", `/v1/public/branches/${code}/connect`, {
    payload: { number: String((nextNumber += 1)) },
  });
  expect(res.statusCode, res.body).toBeLessThan(300);
  const { token } = res.json() as { token: string };
  const [row] = await ctx.db
    .select()
    .from(schema.orders)
    .where(eq(schema.orders.publicToken, token));
  return { token, id: row?.id ?? "" };
}

const staff = async (orderId: string, action: string, payload?: unknown) => {
  const res = await call("POST", `/v1/orders/${orderId}/${action}`, {
    cookie: staffCookie,
    payload,
  });
  expect(res.statusCode, res.body).toBeLessThan(300);
};

/** What the outbox reader does after a change: publish the order's newest outbox row. */
async function publishLatest(orderId: string) {
  const rows = await ctx.db
    .select()
    .from(schema.outbox)
    .where(eq(schema.outbox.orderId, orderId))
    .orderBy(schema.outbox.id);
  const row = rows.at(-1);
  if (!row) throw new Error("no outbox row to publish");
  await publishOutboxRow(row);
  return row;
}

/** Staff tap READY, the window ends, the commit job runs, the outbox row is published. */
async function makeReady(orderId: string) {
  await staff(orderId, "ready");
  const [row] = await ctx.db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
  const at = row?.readyPendingUntil ?? new Date();
  const result = await applyOrderTransition(ctx.db, orderId, (s) =>
    commitReady(s, at, { kind: "system" }),
  );
  expect(result.ok).toBe(true);
  await publishLatest(orderId);
}

const view = (e: { data: unknown } | null) => e?.data as Record<string, unknown>;

describe("customer stream", () => {
  it("sends the order's current view first, with customer fields only", async () => {
    const { token, id } = await connect();
    const s = await customerStream(token);
    expect(s.status).toBe(200);
    expect(s.headers.get("content-type")).toMatch(/^text\/event-stream/);
    expect(s.headers.get("cache-control")).toContain("no-store");
    const first = await s.next();
    expect(first?.event).toBe("order");
    expect(Object.keys(view(first)).sort()).toEqual(CUSTOMER_KEYS);
    expect(view(first)).toMatchObject({ status: "WAITING", acknowledged: false });
    const text = JSON.stringify(first);
    for (const leak of [id, token, branchId]) expect(text).not.toContain(leak);
  });

  it("fans one change out to every phone following the order, once each", async () => {
    const { token, id } = await connect();
    const phones = await Promise.all([1, 2, 3].map(() => customerStream(token)));
    for (const p of phones) expect((await p.next())?.data).toMatchObject({ status: "WAITING" });

    await makeReady(id);
    for (const p of phones) {
      const e = await p.next();
      expect(e?.event).toBe("order");
      expect(view(e)).toMatchObject({ status: "READY", queuePosition: null });
    }
    // The outbox delivers at least once: a replayed row sends nothing new
    await publishLatest(id);
    for (const p of phones) expect(await p.next(400)).toBeNull();
  });

  it("never shows the pending READY or its undo; READY arrives only after the commit", async () => {
    const { token, id } = await connect();
    const s = await customerStream(token);
    await s.next();

    await staff(id, "ready");
    expect(await s.next(500)).toBeNull();
    await staff(id, "undo");
    expect(await s.next(500)).toBeNull();

    await makeReady(id);
    expect(view(await s.next())).toMatchObject({ status: "READY" });
    expect(JSON.stringify(s.events)).not.toMatch(/pending|readyPendingUntil/i);
  });

  it("moves the queue position when an order ahead becomes READY", async () => {
    const ahead = await connect();
    const mine = await connect();
    const s = await customerStream(mine.token);
    const before = view(await s.next()).queuePosition as number;
    expect(before).toBeGreaterThanOrEqual(1);

    await makeReady(ahead.id);
    expect(view(await s.next())).toMatchObject({ status: "WAITING", queuePosition: before - 1 });
  });

  it("shows the recall: back to Preparing with the message", async () => {
    const { token, id } = await connect();
    await makeReady(id);
    const s = await customerStream(token);
    expect(view(await s.next())).toMatchObject({ status: "READY" });

    await staff(id, "recall");
    await publishLatest(id);
    expect(view(await s.next())).toMatchObject({
      status: "WAITING",
      recalled: true,
      queuePosition: null,
    });
  });

  it("a cancelled order ends its stream, and reconnecting answers 204 (stop retrying)", async () => {
    const { token, id } = await connect();
    const s = await customerStream(token);
    await s.next();

    await staff(id, "cancel", { confirmed: true, reason: "out_of_stock" });
    await publishLatest(id);
    expect(view(await s.next())).toMatchObject({
      status: "CANCELLED",
      cancelReason: "out_of_stock",
    });
    expect((await s.next())?.event).toBe("end");
    await s.ended;

    const again = await customerStream(token);
    expect(again.status).toBe(204);
  });

  it("a collected order stays open for the 2-minute undo, and the undo shows READY again", async () => {
    const { token, id } = await connect();
    await makeReady(id);
    const s = await customerStream(token);
    await s.next();

    await staff(id, "collected");
    await publishLatest(id);
    expect(view(await s.next())).toMatchObject({ status: "COLLECTED" });

    await staff(id, "undo");
    await publishLatest(id);
    expect(view(await s.next())).toMatchObject({ status: "READY" });
  });

  it("ends when the undo after COLLECTED runs out, and answers 204 after that", async () => {
    const { token, id } = await connect();
    await makeReady(id);
    await staff(id, "collected");
    // As if collected 2 minutes ago, less 300 ms
    await ctx.db
      .update(schema.orders)
      .set({ collectedAt: new Date(Date.now() - 120_000 + 300) })
      .where(eq(schema.orders.id, id));
    const s = await customerStream(token);
    expect(view(await s.next())).toMatchObject({ status: "COLLECTED" });
    expect((await s.next(2_000))?.event).toBe("end");
    await s.ended;
    expect((await customerStream(token)).status).toBe(204);
  });

  it("sends a heartbeat the page can see: a ping event, not a comment", async () => {
    // A comment never reaches the page's code, so it could not tell a quiet stream from a
    // stuck one (decision 35: the page falls back to checking the status itself)
    const { token } = await connect();
    const s = await customerStream(token);
    expect(await s.nextPing(2_000)).toEqual({ event: "ping", data: {} });
  });

  it("opens with 2 KB of padding, so proxies that hold back small responses pass it on", async () => {
    const { token } = await connect();
    const res = await fetch(`${base}/v1/public/orders/${token}/stream`, {
      headers: { "x-forwarded-for": freshIp() },
    });
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    let received = "";
    while (!received.includes("event: order")) {
      const { value, done } = await reader.read();
      if (done) break;
      received += new TextDecoder().decode(value);
    }
    await reader.cancel();
    const padding = received.split("\n").find((line) => line.startsWith(":")) ?? "";
    expect(padding.length).toBeGreaterThanOrEqual(2048);
    // The padding comes before the first event
    expect(received.indexOf(padding)).toBeLessThan(received.indexOf("event: order"));
  });

  it("rebuilds the view from the database after the Redis subscriber reconnects", async () => {
    const { token, id } = await connect();
    await makeReady(id);
    const s = await customerStream(token);
    expect(view(await s.next())).toMatchObject({ status: "READY" });

    // A change whose message is lost while the subscriber is disconnected
    await staff(id, "recall");
    const list = (await ctx.redis.call("CLIENT", "LIST", "TYPE", "pubsub")) as string;
    const line = list.split("\n").find((l) => l.includes(` name=${ctx.prefix}:live `));
    const clientId = /(?:^|\s)id=(\d+)/.exec(line ?? "")?.[1];
    expect(clientId).toBeDefined();
    await ctx.redis.call("CLIENT", "KILL", "ID", clientId as string);

    expect(view(await s.next(8_000))).toMatchObject({ status: "WAITING", recalled: true });
  });

  it.each(["AAAAAAAAAAAAAAAAAAAAAA", "short"])("answers 404 for the token %j", async (token) => {
    const s = await customerStream(token);
    expect(s.status).toBe(404);
  });

  it("limits how many streams one address can open in a minute", async () => {
    const { token, id } = await connect();
    await staff(id, "cancel", { confirmed: true, reason: "other" });
    const ip = freshIp();
    const statuses: number[] = [];
    for (let i = 0; i < 62; i += 1) {
      statuses.push((await stream(`/v1/public/orders/${token}/stream`, { ip })).status);
    }
    expect(statuses.slice(0, 60).every((st) => st === 204)).toBe(true);
    expect(statuses.slice(60)).toEqual([429, 429]);
  });
});

describe("staff stream", () => {
  const staffStream = (id: string, cookie = staffCookie) =>
    stream(`/v1/branches/${id}/stream`, { cookie });

  it("needs a signed-in member of the branch", async () => {
    expect((await stream(`/v1/branches/${branchId}/stream`)).status).toBe(401);
    const other = await signIn(ctx, `other-${unique()}@example.com`);
    await makeBranch(other.cookie);
    expect((await staffStream(branchId, other.cookie)).status).toBe(404);
  });

  it("sends the open queue first, then new orders, the pending READY and its undo", async () => {
    const waiting = await connect();
    const s = await staffStream(branchId);
    const first = await s.next();
    expect(first?.event).toBe("queue");
    const queue = (first?.data as { orders: { id: string }[] }).orders;
    expect(queue.map((o) => o.id)).toContain(waiting.id);

    const fresh = await connect();
    const created = await s.next();
    expect(created?.event).toBe("order");
    expect(view(created)).toMatchObject({
      id: fresh.id,
      status: "WAITING",
      readyPendingUntil: null,
    });

    await staff(fresh.id, "ready");
    expect(view(await s.next())).toMatchObject({ id: fresh.id, status: "WAITING" });
    expect(view(s.events.at(-1) ?? null).readyPendingUntil).not.toBeNull();

    await staff(fresh.id, "undo");
    expect(view(await s.next())).toMatchObject({ id: fresh.id, readyPendingUntil: null });

    await makeReady(fresh.id);
    // The tap, then the commit published from the outbox
    expect(view(await s.next())).toMatchObject({ id: fresh.id });
    const committed = await s.next();
    expect(view(committed)).toMatchObject({
      id: fresh.id,
      status: "READY",
      readyPendingUntil: null,
    });

    const text = JSON.stringify(s.events);
    expect(text).not.toContain(fresh.token);
    expect(text).not.toContain(waiting.token);
    expect(text).not.toContain("publicToken");
  });

  it("never carries another branch's orders", async () => {
    const otherBranch = await makeBranch(staffCookie);
    const s = await staffStream(otherBranch);
    expect((await s.next())?.event).toBe("queue");
    const mine = await connect();
    await makeReady(mine.id);
    expect(await s.next(500)).toBeNull();
  });
});

describe("stream lifetime", () => {
  it("closes after its maximum lifetime so the browser reconnects (and sign-in is checked)", async () => {
    const short = await buildTestApp({ live: { maxStreamMs: 300 } });
    try {
      await short.app.listen({ host: "127.0.0.1", port: 0 });
      const port = (short.app.server.address() as AddressInfo).port;
      const { token } = await connect();
      const s = await openSse(`http://127.0.0.1:${port}/v1/public/orders/${token}/stream`);
      expect((await s.next())?.event).toBe("order");
      await s.ended;
      expect(s.events.some((e) => e.event === "end")).toBe(false);
    } finally {
      await short.close();
    }
  });

  it("shutting the server down ends its open streams", async () => {
    const other = await buildTestApp();
    await other.app.listen({ host: "127.0.0.1", port: 0 });
    const port = (other.app.server.address() as AddressInfo).port;
    const { token } = await connect();
    const s = await openSse(`http://127.0.0.1:${port}/v1/public/orders/${token}/stream`);
    expect((await s.next())?.event).toBe("order");
    await other.close();
    await s.ended;
  });
});
