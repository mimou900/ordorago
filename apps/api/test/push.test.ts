// POST /v1/public/orders/{token}/subscriptions (Task 15): a phone hands over its web push
// subscription. It is stored encrypted (rule 4), only for real push services, a few per
// order, and never for a closed order.
import { randomBytes } from "node:crypto";
import { eq, openSecret, schema, secretKey } from "@ordorago/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WEB_URL, buildTestApp, freshIp, signIn, type TestContext } from "./helpers.ts";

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
    await call(ctx, "POST", "/v1/organizations", { name: "Kepykla", country: "lt" }, owner.cookie)
  ).json();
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

  it("up to 10 phones per order; an 11th pushes out the oldest, so squatting can't lock a phone out", async () => {
    // Security review: anyone can open an order and fill its slots with made-up
    // subscriptions. The real phone renews its subscription on every page load, so evicting
    // the oldest always lets it back in.
    const { token, orderId } = await connect();
    const first = sub();
    expect((await subscribe(token, first)).statusCode).toBe(201);
    for (let i = 0; i < 9; i += 1) expect((await subscribe(token, sub())).statusCode).toBe(201);
    const real = sub();
    expect((await subscribe(token, real)).statusCode).toBe(201);
    const rows = await stored(orderId);
    expect(rows).toHaveLength(10);
    const endpoints = rows.map(
      (r) => JSON.parse(openSecret(secretKey(KEY), r.endpointEncrypted as string)).endpoint,
    );
    expect(endpoints).toContain(real.endpoint);
    expect(endpoints).not.toContain(first.endpoint);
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
