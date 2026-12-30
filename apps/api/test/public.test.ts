// Public customer endpoints (Blueprint §7): no account, the order token is the only
// credential, and customers never see the pending READY or anything about staff.
import { applyOrderTransition, eq, schema } from "@ordorago/db";
import { commitReady } from "@ordorago/shared/orders";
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

let ctx: TestContext;
beforeAll(async () => {
  ctx = await buildTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const unique = () => Math.random().toString(36).slice(2, 10);
const system = { kind: "system" } as const;

function call(
  method: "GET" | "POST",
  url: string,
  options: { cookie?: string; payload?: unknown; ip?: string } = {},
) {
  return ctx.app.inject({
    method,
    url,
    remoteAddress: options.ip ?? freshIp(),
    headers: { origin: WEB_URL, ...(options.cookie ? { cookie: options.cookie } : {}) },
    ...(options.payload === undefined ? {} : { payload: options.payload as object }),
  });
}

let staffCookie: string;
let branchId: string;
let code: string;

beforeAll(async () => {
  const owner = await signIn(ctx, `owner-${unique()}@example.com`);
  staffCookie = owner.cookie;
  const org = (
    await call("POST", "/v1/organizations", {
      cookie: owner.cookie,
      payload: { ...BUSINESS, name: "Kepykla", country: "lt" },
    })
  ).json();
  await approveOrg(ctx, org.id);
  const branch = (
    await call("POST", `/v1/organizations/${org.id}/branches`, {
      cookie: owner.cookie,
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
  branchId = branch.id;
  const [qr] = await ctx.db
    .select()
    .from(schema.qrCodes)
    .where(eq(schema.qrCodes.branchId, branchId));
  code = qr?.shortCode ?? "";
});

let nextNumber = 200;
async function connect(number?: string) {
  const n = number ?? String((nextNumber += 1));
  const res = await call("POST", `/v1/public/branches/${code}/connect`, { payload: { number: n } });
  expect(res.statusCode, res.body).toBeLessThan(300);
  return res.json() as { token: string; order: Record<string, unknown> };
}

const status = (token: string) => call("GET", `/v1/public/orders/${token}`);

async function orderIdOf(token: string) {
  const [row] = await ctx.db
    .select()
    .from(schema.orders)
    .where(eq(schema.orders.publicToken, token));
  return row?.id ?? "";
}

const staff = (orderId: string, name: string, payload?: unknown) =>
  call("POST", `/v1/orders/${orderId}/${name}`, { cookie: staffCookie, payload });

async function makeReady(orderId: string) {
  await staff(orderId, "ready");
  const [row] = await ctx.db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
  const at = row?.readyPendingUntil ?? new Date();
  const result = await applyOrderTransition(ctx.db, orderId, (st) => commitReady(st, at, system));
  expect(result.ok).toBe(true);
}

describe("the counter QR code", () => {
  it("shows the branch's public details, and nothing internal", async () => {
    const res = await call("GET", `/v1/public/branches/${code.toUpperCase()}`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      code,
      name: "Vilnius Old Town",
      // For the drawing of their shop: the name on its sign, and what they cook (decision 92)
      restaurant: { name: "Kepykla", look: null },
      logoUrl: null,
      pickupText: "Atsiimkite prie prekystalio",
      links: { review: null, instagram: null, facebook: null, tiktok: null, website: null },
      defaultLocale: "lt",
      languages: ["lt", "en"],
      numberFormat: { kind: "range", min: 1, max: 999 },
      // The page may start a scan of the one printed code (decision 63)
      scan: true,
    });
  });

  it("says what they cook, once they said it", async () => {
    const [branch] = await ctx.db
      .select({ orgId: schema.branches.orgId })
      .from(schema.branches)
      .where(eq(schema.branches.id, branchId));
    const org = eq(schema.organizations.id, branch?.orgId ?? "");
    await ctx.db
      .update(schema.organizations)
      .set({ foodKind: "bakery", moreFoods: ["cafe"] })
      .where(org);
    const { restaurant } = (await call("GET", `/v1/public/branches/${code}`)).json();
    await ctx.db.update(schema.organizations).set({ foodKind: null, moreFoods: [] }).where(org);
    expect(restaurant).toEqual({
      name: "Kepykla",
      look: { foodKind: "bakery", also: ["cafe"], dish: null, tint: null },
    });
  });

  it.each(["unknown2", "bad", "has space1", "a".repeat(40)])("answers 404 for %j", async (c) => {
    expect((await call("GET", `/v1/public/branches/${encodeURIComponent(c)}`)).statusCode).toBe(
      404,
    );
  });

  it("cuts off absurdly long codes before any lookup", async () => {
    expect([404, 414]).toContain(
      (await call("GET", `/v1/public/branches/${"a".repeat(300)}`)).statusCode,
    );
  });
});

describe("connect by number", () => {
  it("opens the order and returns a 22-character token and the customer view", async () => {
    const res = await call("POST", `/v1/public/branches/${code}/connect`, {
      payload: { number: "#7" },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(body.order).toMatchObject({ number: "007", status: "WAITING", acknowledged: false });
    const [row] = await ctx.db
      .select()
      .from(schema.orderEvents)
      .where(eq(schema.orderEvents.orderId, await orderIdOf(body.token)));
    expect(row).toMatchObject({ type: "created", actorKind: "customer", actorUserId: null });
  });

  it("a second phone with the same number follows the same shared order", async () => {
    const first = await connect("55");
    const second = await call("POST", `/v1/public/branches/${code}/connect`, {
      payload: { number: "055" },
    });
    expect(second.statusCode).toBe(200);
    expect(second.json().token).toBe(first.token);
  });

  it.each(["1250", "abc", "", "1".repeat(65)])("refuses %j, outside the format", async (n) => {
    const res = await call("POST", `/v1/public/branches/${code}/connect`, {
      payload: { number: n },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toMatch(/number_out_of_format|invalid_request/);
  });

  it("refuses extra fields: the token is always made by the server", async () => {
    const res = await call("POST", `/v1/public/branches/${code}/connect`, {
      payload: { number: "8", publicToken: "AAAAAAAAAAAAAAAAAAAAAA" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("answers 404 for an unknown code", async () => {
    const res = await call("POST", "/v1/public/branches/unknown2/connect", {
      payload: { number: "8" },
    });
    expect(res.statusCode).toBe(404);
  });

  it("limits how many orders one address can open in a minute", async () => {
    const ip = freshIp();
    const codes: number[] = [];
    for (let i = 0; i < 32; i += 1) {
      const res = await call("POST", `/v1/public/branches/${code}/connect`, {
        ip,
        payload: { number: String(600 + i) },
      });
      codes.push(res.statusCode);
    }
    expect(codes.filter((c) => c === 429).length).toBeGreaterThan(0);
    expect(codes.slice(0, 30).every((c) => c < 300)).toBe(true);
  });
});

describe("order status", () => {
  it("never shows the pending READY: it stays Preparing until the commit", async () => {
    const { token } = await connect();
    const id = await orderIdOf(token);
    await staff(id, "ready");
    const pending = (await status(token)).json();
    expect(pending.status).toBe("WAITING");
    expect(JSON.stringify(pending)).not.toMatch(/pending/i);

    await makeReady(id);
    expect((await status(token)).json().status).toBe("READY");
  });

  it("says nothing about staff, ids or the token itself", async () => {
    const { token } = await connect();
    const id = await orderIdOf(token);
    await makeReady(id);
    await staff(id, "recall");
    const body = (await status(token)).json();
    const text = JSON.stringify(body);
    for (const leak of [id, token, branchId, "actor", "userId", "staff"]) {
      expect(text).not.toContain(leak);
    }
    expect(Object.keys(body).sort()).toEqual([
      "acknowledged",
      "branch",
      "cancelReason",
      "number",
      "queuePosition",
      "recalled",
      "since",
      "status",
    ]);
  });

  it("says when the order was placed, for the App Clip's order card (never an estimate)", async () => {
    const { token } = await connect();
    const [row] = await ctx.db
      .select({ createdAt: schema.orders.createdAt })
      .from(schema.orders)
      .where(eq(schema.orders.id, await orderIdOf(token)));
    expect((await status(token)).json().since).toBe(row?.createdAt.toISOString());
  });

  it("counts real orders still waiting ahead today, and none once it is READY", async () => {
    const a = await connect();
    const b = await connect();
    const c = await connect();
    const before = (await status(c.token)).json().queuePosition as number;
    expect(before).toBeGreaterThanOrEqual(2);

    await makeReady(await orderIdOf(a.token));
    expect((await status(c.token)).json().queuePosition).toBe(before - 1);
    await staff(await orderIdOf(b.token), "cancel", { confirmed: true, reason: "other" });
    expect((await status(c.token)).json().queuePosition).toBe(before - 2);

    await makeReady(await orderIdOf(c.token));
    expect((await status(c.token)).json().queuePosition).toBeNull();
  });

  it("shows the recall, with no queue position while the message shows", async () => {
    const { token } = await connect();
    const id = await orderIdOf(token);
    await makeReady(id);
    await staff(id, "recall");
    expect((await status(token)).json()).toMatchObject({
      status: "WAITING",
      recalled: true,
      queuePosition: null,
    });
  });

  it("gives the cancel reason code, translated on the page", async () => {
    const { token } = await connect();
    await staff(await orderIdOf(token), "cancel", { confirmed: true, reason: "out_of_stock" });
    expect((await status(token)).json()).toMatchObject({
      status: "CANCELLED",
      cancelReason: "out_of_stock",
    });
  });

  it("shows the branch details the page needs", async () => {
    const { token } = await connect();
    expect((await status(token)).json().branch).toEqual({
      code,
      name: "Vilnius Old Town",
      logoUrl: null,
      pickupText: "Atsiimkite prie prekystalio",
    });
  });

  it.each(["AAAAAAAAAAAAAAAAAAAAAA", "short", "has.dots.in.it.123456789", "a".repeat(80)])(
    "answers 404 for the token %j",
    async (token) => {
      const res = await status(token);
      expect(res.statusCode).toBe(404);
      expect(res.json().code).toBe("not_found");
    },
  );

  it("limits status reads per address, even when the token changes every time", async () => {
    const { token } = await connect();
    const ip = freshIp();
    const codes: number[] = [];
    for (let i = 0; i < 305; i += 1) {
      // Mostly made-up tokens, as someone guessing would send
      const t = i % 10 === 0 ? token : `${String(i).padStart(4, "0")}AAAAAAAAAAAAAAAAAA`;
      const res = await call("GET", `/v1/public/orders/${t}`, { ip });
      codes.push(res.statusCode);
    }
    expect(codes.slice(0, 300).every((c) => c === 200 || c === 404)).toBe(true);
    expect(codes.slice(300)).toEqual([429, 429, 429, 429, 429]);
  });
});

describe("I'm coming", () => {
  it("is refused before READY", async () => {
    const { token } = await connect();
    const res = await call("POST", `/v1/public/orders/${token}/acknowledge`);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("not_ready");
  });

  it("marks the order on its way; a second phone tapping it too is fine", async () => {
    const { token } = await connect();
    const id = await orderIdOf(token);
    await makeReady(id);
    const first = await call("POST", `/v1/public/orders/${token}/acknowledge`);
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({ status: "READY", acknowledged: true });
    const second = await call("POST", `/v1/public/orders/${token}/acknowledge`);
    expect(second.statusCode).toBe(200);
    const events = await ctx.db
      .select()
      .from(schema.orderEvents)
      .where(eq(schema.orderEvents.orderId, id))
      .orderBy(schema.orderEvents.id);
    expect(events.filter((e) => e.type === "acknowledged")).toHaveLength(1);
    expect(events.at(-1)).toMatchObject({ actorKind: "customer", actorUserId: null });
  });

  it("answers 404 for an unknown token", async () => {
    const res = await call("POST", "/v1/public/orders/AAAAAAAAAAAAAAAAAAAAAA/acknowledge");
    expect(res.statusCode).toBe(404);
  });
});

describe("the private star rating", () => {
  async function collectedOrder() {
    const { token } = await connect();
    const orderId = await orderIdOf(token);
    await makeReady(orderId);
    expect((await staff(orderId, "collected")).statusCode).toBeLessThan(300);
    return { token, orderId };
  }
  const rate = (token: string, payload: unknown) =>
    call("POST", `/v1/public/orders/${token}/rating`, { payload });
  async function stored(orderId: string) {
    const [row] = await ctx.db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
    return { rating: row?.rating ?? null, ratedAt: row?.ratedAt ?? null };
  }

  it("a collected order takes 1 to 5 stars; a new rating replaces the last", async () => {
    const { token, orderId } = await collectedOrder();
    expect((await rate(token, { rating: 4 })).statusCode).toBe(204);
    expect((await stored(orderId)).rating).toBe(4);
    expect((await stored(orderId)).ratedAt).toBeInstanceOf(Date);
    expect((await rate(token, { rating: 2 })).statusCode).toBe(204);
    expect((await stored(orderId)).rating).toBe(2);
  });

  it("the rating is never shown back to the phones following the order", async () => {
    const { token } = await collectedOrder();
    await rate(token, { rating: 5 });
    expect((await status(token)).json()).not.toHaveProperty("rating");
  });

  it.each([0, 6, 3.5, "4", null])("refuses %j stars", async (rating) => {
    const { token, orderId } = await collectedOrder();
    expect((await rate(token, { rating })).statusCode).toBe(400);
    expect((await stored(orderId)).rating).toBeNull();
  });

  it("an order that is not collected can't be rated", async () => {
    const { token, orderId } = await connect().then(async (c) => ({
      ...c,
      orderId: await orderIdOf(c.token),
    }));
    const res = await rate(token, { rating: 5 });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: "not_ratable" });
    expect((await stored(orderId)).rating).toBeNull();
  });

  it("a day after collecting, the order can't be rated any more", async () => {
    const { token, orderId } = await collectedOrder();
    await ctx.db
      .update(schema.orders)
      .set({ collectedAt: new Date(Date.now() - 25 * 60 * 60 * 1000) })
      .where(eq(schema.orders.id, orderId));
    expect((await rate(token, { rating: 5 })).statusCode).toBe(409);
  });

  it("an unknown token answers 404", async () => {
    expect((await rate("AAAAAAAAAAAAAAAAAAAAAA", { rating: 5 })).statusCode).toBe(404);
  });

  it("one address rates at most 3 different orders a day at a branch; changing one still works", async () => {
    const ip = freshIp();
    const orders = [];
    for (let i = 0; i < 4; i += 1) orders.push(await collectedOrder());
    const rateFrom = (token: string, rating: number) =>
      call("POST", `/v1/public/orders/${token}/rating`, { payload: { rating }, ip });
    for (const o of orders.slice(0, 3)) {
      const r = await rateFrom(o.token, 5);
      expect(r.statusCode, r.body).toBe(204);
    }
    const fourth = orders[3] as { token: string; orderId: string };
    expect((await rateFrom(fourth.token, 1)).statusCode).toBe(429);
    expect((await stored(fourth.orderId)).rating).toBeNull();
    expect((await rateFrom((orders[0] as { token: string }).token, 4)).statusCode).toBe(204);
    // Nor do several tries at once slip past, or leave the order open to a later one
    const together = await Promise.all([1, 2, 3, 4].map((n) => rateFrom(fourth.token, n)));
    expect(together.map((r) => r.statusCode)).toEqual([429, 429, 429, 429]);
    expect((await rateFrom(fourth.token, 1)).statusCode).toBe(429);
    // Another address is not held back
    expect((await rate(fourth.token, { rating: 1 })).statusCode).toBe(204);
  });
});
