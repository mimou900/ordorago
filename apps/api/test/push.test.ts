// POST /v1/public/orders/{token}/subscriptions (Task 15): a phone hands over its web push
// subscription. It is stored encrypted (rule 4), only for real push services, a few per
// order, and never for a closed order.
import { randomBytes } from "node:crypto";
import { eq, openSecret, schema, sealSecret, secretKey } from "@ordorago/db";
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

const KEY = randomBytes(32).toString("base64url");
let ctx: TestContext;
let off: TestContext;
beforeAll(async () => {
  ctx = await buildTestApp({ env: { PUSH_ENCRYPTION_KEY: KEY } });
  off = await buildTestApp();
});
afterAll(async () => {
  await ctx.close();
  await off.close();
});

const unique = () => Math.random().toString(36).slice(2, 10);
const keys = {
  p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString("base64url"),
  auth: Buffer.alloc(16, 9).toString("base64url"),
};
const sub = (id = unique()) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${id}`,
  expirationTime: null,
  keys,
});

function call(
  app: TestContext,
  method: "GET" | "POST",
  url: string,
  payload?: unknown,
  cookie?: string,
) {
  return app.app.inject({
    method,
    url,
    remoteAddress: freshIp(),
    headers: { origin: WEB_URL, ...(cookie ? { cookie } : {}) },
    ...(payload === undefined ? {} : { payload: payload as object }),
  });
}

let code: string;
let staffCookie: string;
beforeAll(async () => {
  const owner = await signIn(ctx, `owner-${unique()}@example.com`);
  staffCookie = owner.cookie;
  const org = (
    await call(
      ctx,
      "POST",
      "/v1/organizations",
      { ...BUSINESS, name: "Kepykla", country: "lt" },
      owner.cookie,
    )
  ).json();
  await approveOrg(ctx, org.id);
  const branch = (
    await call(
      ctx,
      "POST",
      `/v1/organizations/${org.id}/branches`,
      {
        name: "Test",
        slug: `t-${unique()}`,
        timezone: "Europe/Vilnius",
        defaultLocale: "lt",
        pickupText: "Prie prekystalio",
        settings: { languages: ["lt", "en"], numberFormat: { kind: "range", min: 1, max: 999 } },
      },
      owner.cookie,
    )
  ).json();
  const [qr] = await ctx.db
    .select()
    .from(schema.qrCodes)
    .where(eq(schema.qrCodes.branchId, branch.id));
  code = qr?.shortCode ?? "";
});

let next = 400;
async function connect() {
  const res = await call(ctx, "POST", `/v1/public/branches/${code}/connect`, {
    number: String((next += 1)),
  });
  expect(res.statusCode).toBeLessThan(300);
  const { token } = res.json() as { token: string };
  const [order] = await ctx.db
    .select()
    .from(schema.orders)
    .where(eq(schema.orders.publicToken, token));
  return { token, orderId: order?.id as string };
}

const subscribe = (token: string, subscription: unknown, locale = "lt", app = ctx) =>
  call(app, "POST", `/v1/public/orders/${token}/subscriptions`, { subscription, locale });

const stored = (orderId: string) =>
  ctx.db.select().from(schema.subscriptions).where(eq(schema.subscriptions.orderId, orderId));

describe("subscribing a phone to web push", () => {
  it("stores the subscription encrypted, with the language, and answers 201", async () => {
    const { token, orderId } = await connect();
    const s = sub();
    const res = await subscribe(token, s, "fr");
    expect(res.statusCode).toBe(201);
    const rows = await stored(orderId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ channel: "webpush", locale: "fr", revokedAt: null });
    // Never in clear in the database
    expect(rows[0]?.endpointEncrypted).not.toContain("fcm.googleapis.com");
    const opened = JSON.parse(openSecret(secretKey(KEY), rows[0]?.endpointEncrypted as string));
    expect(opened).toEqual({ endpoint: s.endpoint, keys: s.keys });
  });

  it("the same phone subscribing again stores nothing new", async () => {
    const { token, orderId } = await connect();
    const s = sub();
    expect((await subscribe(token, s)).statusCode).toBe(201);
    expect((await subscribe(token, s)).statusCode).toBe(201);
    expect(await stored(orderId)).toHaveLength(1);
  });

  it("an 11th phone always gets in (the newest unverified makes room): no request can lock a phone out", async () => {
    // Security review: refusing when full (or a per-order brake) would let anyone with the
    // QR code lock the customer out with a few requests. Evicting the oldest never refuses.
    const { token, orderId } = await connect();
    const phones = Array.from({ length: 11 }, () => sub());
    for (const p of phones) expect((await subscribe(token, p)).statusCode).toBe(201);
    const endpoints = (await stored(orderId)).map(
      (r) => JSON.parse(openSecret(secretKey(KEY), r.endpointEncrypted as string)).endpoint,
    );
    expect(endpoints).toHaveLength(10);
    expect(endpoints).toContain(phones[10]?.endpoint);
    // Unverified ones go newest first, so the earlier phones keep their places
    expect(endpoints).toContain(phones[0]?.endpoint);
    expect(endpoints).not.toContain(phones[9]?.endpoint);
  });

  it("a pre-filled order: the real phone still gets in", async () => {
    // Security review: someone filled the order's 10 slots before the customer arrived
    const { token, orderId } = await connect();
    const anHourAgo = new Date(Date.now() - 3600_000);
    const fakes = Array.from({ length: 10 }, () => sub());
    await ctx.db.insert(schema.subscriptions).values(
      fakes.map((f, i) => ({
        orderId,
        channel: "webpush" as const,
        locale: "lt",
        endpointEncrypted: sealSecret(
          secretKey(KEY),
          JSON.stringify({ endpoint: f.endpoint, keys }),
        ),
        createdAt: new Date(anHourAgo.getTime() + i * 1000),
      })),
    );
    const real = sub();
    expect((await subscribe(token, real)).statusCode).toBe(201);
    const endpoints = (await stored(orderId)).map(
      (r) => JSON.parse(openSecret(secretKey(KEY), r.endpointEncrypted as string)).endpoint,
    );
    expect(endpoints).toHaveLength(10);
    expect(endpoints).toContain(real.endpoint);
    // Unverified for an hour: failed, so the oldest of them makes room
    expect(endpoints).not.toContain(fakes[0]?.endpoint);
    // And one more fake after the real phone never pushes the real phone out
    expect((await subscribe(token, sub())).statusCode).toBe(201);
    expect(await endpointsOf(orderId)).toContain(real.endpoint);
  });

  it("a new phone starts unverified, and its verification push is queued for the worker", async () => {
    const { token, orderId } = await connect();
    expect((await subscribe(token, sub())).statusCode).toBe(201);
    const [row] = await stored(orderId);
    expect(row?.verifiedAt).toBeNull();
    const job = await ctx.queue.getJob(`push-verify-${row?.id}`);
    expect(job?.data).toEqual({ subscriptionId: row?.id });
  });

  it("the same phone renewing queues no second verification", async () => {
    const { token, orderId } = await connect();
    const s = sub();
    await subscribe(token, s);
    const [row] = await stored(orderId);
    await (await ctx.queue.getJob(`push-verify-${row?.id}`))?.remove();
    await subscribe(token, s);
    expect(await ctx.queue.getJob(`push-verify-${row?.id}`)).toBeUndefined();
  });

  /** Fills an order with 10 phones subscribed an hour ago, some verified. */
  async function prefill(orderId: string, verified: boolean[]) {
    const anHourAgo = Date.now() - 3600_000;
    const phones = verified.map(() => sub());
    await ctx.db.insert(schema.subscriptions).values(
      phones.map((p, i) => ({
        orderId,
        channel: "webpush" as const,
        locale: "lt",
        endpointEncrypted: sealSecret(
          secretKey(KEY),
          JSON.stringify({ endpoint: p.endpoint, keys }),
        ),
        createdAt: new Date(anHourAgo + i * 1000),
        verifiedAt: verified[i] ? new Date(anHourAgo + i * 1000 + 500) : null,
      })),
    );
    return phones;
  }
  const endpointsOf = async (orderId: string) =>
    (await stored(orderId)).map(
      (r) => JSON.parse(openSecret(secretKey(KEY), r.endpointEncrypted as string)).endpoint,
    );

  it("full: an unverified phone makes room before any verified one, even a newer one", async () => {
    const { token, orderId } = await connect();
    // 9 verified real phones, then 1 unverified (made up) newest of all
    const phones = await prefill(orderId, [...Array(9).fill(true), false]);
    const real = sub();
    expect((await subscribe(token, real)).statusCode).toBe(201);
    const endpoints = await endpointsOf(orderId);
    expect(endpoints).toHaveLength(10);
    expect(endpoints).toContain(real.endpoint);
    expect(endpoints).not.toContain(phones[9]?.endpoint);
    // Every verified phone is still there
    for (const p of phones.slice(0, 9)) expect(endpoints).toContain(p.endpoint);
  });

  it("a flood right after a real phone subscribed never pushes it out while it is verified", async () => {
    // Security review: the real phone is unverified for a second or two
    const { token, orderId } = await connect();
    const real = sub();
    expect((await subscribe(token, real)).statusCode).toBe(201);
    for (let i = 0; i < 15; i += 1) expect((await subscribe(token, sub())).statusCode).toBe(201);
    const endpoints = await endpointsOf(orderId);
    expect(endpoints).toHaveLength(10);
    expect(endpoints).toContain(real.endpoint);
  });

  it("renewing a phone still unverified gives it another verification", async () => {
    const { token, orderId } = await connect();
    const s = sub();
    await subscribe(token, s);
    await subscribe(token, s);
    const [row] = await stored(orderId);
    const again = `push-verify-${row?.id}-${Math.floor(Date.now() / 600_000)}`;
    expect((await ctx.queue.getJob(again))?.data).toEqual({ subscriptionId: row?.id });
  });

  it("one phone follows at most 2 open orders: a third is refused, until one closes", async () => {
    // Security review: real subscriptions made once must not be reusable on every order
    const s = sub();
    const first = await connect();
    const second = await connect();
    const third = await connect();
    expect((await subscribe(first.token, s)).statusCode).toBe(201);
    expect((await subscribe(second.token, s)).statusCode).toBe(201);
    const refused = await subscribe(third.token, s);
    expect(refused.statusCode).toBe(409);
    expect(refused.json().code).toBe("too_many_orders");
    expect(await stored(third.orderId)).toHaveLength(0);
    // The first order closes: the phone may follow a new one
    await call(
      ctx,
      "POST",
      `/v1/orders/${first.orderId}/cancel`,
      { confirmed: true, reason: "other" },
      staffCookie,
    );
    expect((await subscribe(third.token, s)).statusCode).toBe(201);
  });

  it("the 2-order limit holds when one phone subscribes to many orders at once", async () => {
    // Security review: the count and the insert happen under one lock per endpoint
    const s = sub();
    const orders = await Promise.all(Array.from({ length: 5 }, () => connect()));
    const results = await Promise.all(orders.map((o) => subscribe(o.token, s)));
    expect(results.filter((r) => r.statusCode === 201)).toHaveLength(2);
    expect(results.filter((r) => r.statusCode === 409)).toHaveLength(3);
  });

  it("the stored endpoint hash finds the same phone again (renewal adds nothing)", async () => {
    const { token, orderId } = await connect();
    const s = sub();
    await subscribe(token, s);
    await subscribe(token, s);
    const rows = await stored(orderId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.endpointHash).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("full of verified phones only: the oldest makes room, as a last resort", async () => {
    const { token, orderId } = await connect();
    const phones = await prefill(orderId, Array(10).fill(true));
    const real = sub();
    expect((await subscribe(token, real)).statusCode).toBe(201);
    const endpoints = await endpointsOf(orderId);
    expect(endpoints).toContain(real.endpoint);
    expect(endpoints).not.toContain(phones[0]?.endpoint);
  });

  it.each([
    ["an address that is not a push service", { ...sub(), endpoint: "https://evil.example/x" }],
    ["an internal address", { ...sub(), endpoint: "https://169.254.169.254/latest" }],
    ["missing keys", { endpoint: sub().endpoint }],
  ])("refuses %s with 400 and stores nothing", async (_name, s) => {
    const { token, orderId } = await connect();
    expect((await subscribe(token, s)).statusCode).toBe(400);
    expect(await stored(orderId)).toHaveLength(0);
  });

  it("an unknown or malformed token answers 404", async () => {
    expect((await subscribe("AbCdEfGhIjKlMnOpQrStUv", sub())).statusCode).toBe(404);
    expect((await subscribe("nope", sub())).statusCode).toBe(404);
  });

  it("a closed order takes no subscription (409)", async () => {
    const { token, orderId } = await connect();
    await call(
      ctx,
      "POST",
      `/v1/orders/${orderId}/cancel`,
      { confirmed: true, reason: "other" },
      staffCookie,
    );
    const res = await subscribe(token, sub());
    expect(res.statusCode).toBe(409);
    expect(await stored(orderId)).toHaveLength(0);
  });

  it("without an encryption key, push is off: 503 and nothing stored", async () => {
    const { token } = await connect();
    const res = await subscribe(token, sub(), "lt", off);
    expect(res.statusCode).toBe(503);
    expect(res.json().code).toBe("push_unavailable");
  });
});

describe("subscribing the App Clip's order card (Live Activity, Task 20b)", () => {
  const pushToken = () => randomBytes(40).toString("hex");
  const card = (token: string, push: string, locale = "lt") =>
    call(ctx, "POST", `/v1/public/orders/${token}/subscriptions`, {
      channel: "liveactivity",
      pushToken: push,
      locale,
    });

  it("stores the card's token sealed, as a liveactivity row, and queues verification", async () => {
    const { token, orderId } = await connect();
    const push = pushToken();
    expect((await card(token, push, "fr")).statusCode).toBe(201);
    const rows = await stored(orderId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ channel: "liveactivity", locale: "fr", verifiedAt: null });
    expect(rows[0]?.endpointEncrypted).not.toContain(push);
    const opened = JSON.parse(openSecret(secretKey(KEY), rows[0]?.endpointEncrypted as string));
    expect(opened).toEqual({ pushToken: push });
    expect(await ctx.queue.getJob(`push-verify-${rows[0]?.id}`)).toBeTruthy();
  });

  it("the card and the App Clip on one phone are separate rows; the same card again adds nothing", async () => {
    const { token, orderId } = await connect();
    const push = pushToken();
    expect((await card(token, push)).statusCode).toBe(201);
    expect((await card(token, push)).statusCode).toBe(201);
    expect(
      (
        await call(ctx, "POST", `/v1/public/orders/${token}/subscriptions`, {
          channel: "appclip",
          deviceToken: randomBytes(32).toString("hex"),
          locale: "lt",
        })
      ).statusCode,
    ).toBe(201);
    const channels = (await stored(orderId)).map((r) => r.channel).sort();
    expect(channels).toEqual(["appclip", "liveactivity"]);
  });

  it("a card token can't pose as an App Clip token: each channel has its own hash", async () => {
    const { token, orderId } = await connect();
    const same = randomBytes(32).toString("hex");
    expect((await card(token, same)).statusCode).toBe(201);
    expect(
      (
        await call(ctx, "POST", `/v1/public/orders/${token}/subscriptions`, {
          channel: "appclip",
          deviceToken: same,
          locale: "lt",
        })
      ).statusCode,
    ).toBe(201);
    const rows = await stored(orderId);
    expect(new Set(rows.map((r) => r.endpointHash)).size).toBe(2);
  });
});

describe("subscribing an App Clip to APNs (Task 20a)", () => {
  const deviceToken = () => randomBytes(32).toString("hex");
  const clip = (token: string, device: string, locale = "lt") =>
    call(ctx, "POST", `/v1/public/orders/${token}/subscriptions`, {
      channel: "appclip",
      deviceToken: device,
      locale,
    });

  it("stores the token sealed, as an appclip row with its language, and queues verification", async () => {
    const { token, orderId } = await connect();
    const device = deviceToken();
    const res = await clip(token, device, "fr");
    expect(res.statusCode).toBe(201);
    const rows = await stored(orderId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ channel: "appclip", locale: "fr", verifiedAt: null });
    // Never in clear in the database (rule 4)
    expect(rows[0]?.endpointEncrypted).not.toContain(device);
    const opened = JSON.parse(openSecret(secretKey(KEY), rows[0]?.endpointEncrypted as string));
    expect(opened).toEqual({ deviceToken: device });
    const job = await ctx.queue.getJob(`push-verify-${rows[0]?.id}`);
    expect(job?.data).toEqual({ subscriptionId: rows[0]?.id });
  });

  it("the full app's token and its card's are sealed with app full (Task 21a)", async () => {
    const { token, orderId } = await connect();
    const device = deviceToken();
    const card = deviceToken();
    const base = `/v1/public/orders/${token}/subscriptions`;
    const a = await call(ctx, "POST", base, {
      channel: "appclip",
      deviceToken: device,
      app: "full",
      locale: "en",
    });
    const b = await call(ctx, "POST", base, {
      channel: "liveactivity",
      pushToken: card,
      app: "full",
      locale: "en",
    });
    expect([a.statusCode, b.statusCode]).toEqual([201, 201]);
    const opened = (await stored(orderId)).map((r) =>
      JSON.parse(openSecret(secretKey(KEY), r.endpointEncrypted as string)),
    );
    expect(opened).toEqual(
      expect.arrayContaining([
        { deviceToken: device, app: "full" },
        { pushToken: card, app: "full" },
      ]),
    );
  });

  it("an unknown app is refused", async () => {
    const { token } = await connect();
    const res = await call(ctx, "POST", `/v1/public/orders/${token}/subscriptions`, {
      channel: "appclip",
      deviceToken: deviceToken(),
      app: "android",
      locale: "en",
    });
    expect(res.statusCode).toBe(400);
  });

  it("the same App Clip registering again stores nothing new", async () => {
    const { token, orderId } = await connect();
    const device = deviceToken();
    expect((await clip(token, device)).statusCode).toBe(201);
    expect((await clip(token, device, "en")).statusCode).toBe(201);
    const rows = await stored(orderId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.locale).toBe("en");
  });

  it("a web push phone and an App Clip on the same order are kept apart", async () => {
    const { token, orderId } = await connect();
    expect((await subscribe(token, sub())).statusCode).toBe(201);
    expect((await clip(token, deviceToken())).statusCode).toBe(201);
    const channels = (await stored(orderId)).map((r) => r.channel).sort();
    expect(channels).toEqual(["appclip", "webpush"]);
  });

  it("an 11th App Clip gets in and the order keeps 10, as for web push", async () => {
    const { token, orderId } = await connect();
    for (let i = 0; i < 11; i += 1) expect((await clip(token, deviceToken())).statusCode).toBe(201);
    expect(await stored(orderId)).toHaveLength(10);
  });

  it("one App Clip follows at most 2 open orders", async () => {
    const device = deviceToken();
    const orders = await Promise.all(Array.from({ length: 4 }, () => connect()));
    const results = await Promise.all(orders.map((o) => clip(o.token, device)));
    expect(results.filter((r) => r.statusCode === 201)).toHaveLength(2);
    expect(results.filter((r) => r.statusCode === 409)).toHaveLength(2);
  });

  it("a closed order takes no App Clip (409), and a bad token is refused (400)", async () => {
    const { token, orderId } = await connect();
    expect((await clip(token, "not-a-token")).statusCode).toBe(400);
    await call(
      ctx,
      "POST",
      `/v1/orders/${orderId}/cancel`,
      { confirmed: true, reason: "other" },
      staffCookie,
    );
    expect((await clip(token, deviceToken())).statusCode).toBe(409);
    expect(await stored(orderId)).toHaveLength(0);
  });
});
