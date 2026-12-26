// Our admin page (decision 65): only for our own addresses; check, ask for a fix, pause, health.
import { and, eq, isNull, schema } from "@ordorago/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { notDeleted, stillThere } from "../src/delete-restaurant.ts";
import { BUSINESS, WEB_URL, buildTestApp, freshIp, signIn, type TestContext } from "./helpers.ts";

const ADMIN = "us@ordorago.test";
let ctx: TestContext;
let us: string;
beforeAll(async () => {
  ctx = await buildTestApp({ env: { ADMIN_EMAILS: `someone@ordorago.test, ${ADMIN}` } });
  us = (await signIn(ctx, ADMIN)).cookie;
});
afterAll(() => ctx.close());

let n = 0;
const unique = () => `${Date.now().toString(36)}a${(n += 1)}`;
const call = (method: "GET" | "POST", url: string, cookie?: string, payload?: object) =>
  ctx.app.inject({
    method,
    url,
    remoteAddress: freshIp(),
    headers: { origin: WEB_URL, ...(cookie ? { cookie } : {}) },
    ...(payload ? { payload } : {}),
  });

async function restaurant(details: object = {}) {
  const email = `owner-${unique()}@example.com`;
  const { cookie } = await signIn(ctx, email);
  const org = (
    await call("POST", "/v1/organizations", cookie, {
      ...BUSINESS,
      name: `Bella ${unique()}`,
      country: "LT",
      address: `Testo g. ${unique()}, Vilnius`,
      companyNumber: String(300_000_000 + Math.floor(Math.random() * 99_999_999)),
      ...details,
    })
  ).json() as { id: string; name: string };
  return { cookie, email, ...org };
}
async function branchOf(shop: { id: string; cookie: string }) {
  const res = await call("POST", `/v1/organizations/${shop.id}/branches`, shop.cookie, {
    name: "Vilnius",
    slug: `vilnius-${unique()}`,
    timezone: "Europe/Vilnius",
    defaultLocale: "lt",
    pickupText: "Prie prekystalio",
    settings: { languages: ["lt"], numberFormat: { kind: "range", min: 1, max: 999 } },
  });
  return (res.json() as { id: string }).id;
}
const toCheck = async () =>
  (await call("GET", "/v1/admin/to-check", us)).json() as { id: string; submittedAt: string }[];
async function decide(id: string, decision: string, seen?: string) {
  const submittedAt = seen ?? (await toCheck()).find((o) => o.id === id)?.submittedAt ?? null;
  return call("POST", `/v1/admin/organizations/${id}/decide`, us, { decision, submittedAt });
}

describe("who may open it", () => {
  it("nobody else learns that it exists", async () => {
    const shop = await restaurant();
    const routes = [
      ["GET", "/v1/admin/to-check"],
      ["GET", "/v1/admin/restaurants"],
      ["GET", "/v1/admin/health"],
      [
        "POST",
        `/v1/admin/organizations/${shop.id}/decide`,
        { decision: "approved", submittedAt: null },
      ],
      ["POST", `/v1/admin/organizations/${shop.id}/ask-fix`, { fields: ["phone"] }],
      ["POST", `/v1/admin/organizations/${shop.id}/pause`, { paused: true }],
      ["GET", `/v1/admin/organizations/${shop.id}/payments`],
      [
        "POST",
        `/v1/admin/organizations/${shop.id}/refund`,
        { payment: "ch_1", cents: 1, stop: true },
      ],
      ["POST", `/v1/admin/organizations/${shop.id}/delete`, { name: shop.name }],
    ] as const;
    for (const [method, url, body] of routes) {
      expect((await call(method, url, undefined, body)).statusCode, url).toBe(401);
      expect((await call(method, url, shop.cookie, body)).statusCode, url).toBe(404);
    }
    expect((await toCheck()).map((o) => o.id)).toContain(shop.id);
  });

  it("an address that was not proven is not enough", async () => {
    await ctx.db
      .update(schema.user)
      .set({ emailVerified: false })
      .where(eq(schema.user.email, ADMIN));
    expect((await call("GET", "/v1/admin/health", us)).statusCode).toBe(404);
    await ctx.db
      .update(schema.user)
      .set({ emailVerified: true })
      .where(eq(schema.user.email, ADMIN));
    expect((await call("GET", "/v1/admin/health", us)).statusCode).toBe(200);
  });

  it("without addresses there is no admin page", async () => {
    const other = await buildTestApp();
    const { cookie } = await signIn(other, ADMIN);
    const res = await other.app.inject({ url: "/v1/admin/health", headers: { cookie } });
    expect(res.statusCode).toBe(404);
    await other.close();
  });
});

describe("checking a restaurant", () => {
  it("approves once, and tells the owner", async () => {
    const shop = await restaurant();
    const res = await decide(shop.id, "approved");
    expect(res.json()).toEqual({
      reviewStatus: "approved",
      plan: "trial",
      emailed: true,
      settled: true,
    });
    expect(ctx.reviewDecisions.at(-1)).toMatchObject({ to: shop.email, approved: true });
    expect((await decide(shop.id, "rejected")).json().code).toBe("already_started");
    expect((await toCheck()).map((o) => o.id)).not.toContain(shop.id);
  });

  it("asks for a correction; the owner sends only that, and it comes back to us", async () => {
    const shop = await restaurant();
    const fix = (body: object) =>
      call("POST", `/v1/organizations/${shop.id}/fix`, shop.cookie, body);
    expect((await fix({ phone: "+370 600 11111" })).statusCode).toBe(409);
    await call("POST", `/v1/admin/organizations/${shop.id}/ask-fix`, us, {
      fields: ["phone", "address"],
    });
    expect(ctx.fixRequests.at(-1)).toMatchObject({ to: shop.email, fields: ["address", "phone"] });
    // Still in the list, so nobody is forgotten, with what we wait for
    expect((await toCheck()).find((o) => o.id === shop.id)).toMatchObject({
      fix: ["address", "phone"],
    });
    const mine = async () => (await call("GET", "/v1/organizations", shop.cookie)).json()[0];
    expect((await mine()).fix).toEqual(["address", "phone"]);

    expect((await fix({ phone: "+370 600 11111" })).statusCode).toBe(400);
    const sent = await fix({
      phone: "+370 600 11111",
      address: "Pilies g. 3, Vilnius",
      companyNumber: "111111111",
      name: "Another name",
    });
    expect(sent.statusCode, sent.body).toBe(200);
    expect((await mine()).fix).toEqual([]);
    const back = (await toCheck()).find((o) => o.id === shop.id);
    expect(back).toMatchObject({ name: shop.name, address: "Pilies g. 3, Vilnius" });
    expect(back).not.toMatchObject({ companyNumber: "111111111" });
    const stranger = await restaurant();
    const url = `/v1/organizations/${shop.id}/fix`;
    expect((await call("POST", url, stranger.cookie, { phone: "+37060011111" })).statusCode).toBe(
      404,
    );
  });
});

it("a correction can't hide that they had their free days", async () => {
  const same = { address: `Testo g. ${unique()}, Vilnius` };
  // Both sign up before either is decided
  const first = await restaurant(same);
  const second = await restaurant(same);
  await decide(first.id, "approved");
  await call("POST", `/v1/admin/organizations/${second.id}/ask-fix`, us, { fields: ["address"] });
  await call("POST", `/v1/organizations/${second.id}/fix`, second.cookie, {
    address: "Kita g. 99, Kaunas",
  });
  expect((await toCheck()).find((o) => o.id === second.id)).toMatchObject({ earlier: first.name });
  expect((await decide(second.id, "approved")).json().plan).toBe("free");
});

it("only one of two decisions sent together counts, and one email leaves", async () => {
  const shop = await restaurant();
  const both = await Promise.all([decide(shop.id, "approved"), decide(shop.id, "rejected")]);
  expect(both.map((r) => r.statusCode).sort()).toEqual([200, 409]);
  expect(ctx.reviewDecisions.filter((d) => d.to === shop.email)).toHaveLength(1);
});

it("approves only the details we looked at", async () => {
  const shop = await restaurant();
  const seen = (await toCheck()).find((o) => o.id === shop.id)?.submittedAt;
  await call("POST", `/v1/admin/organizations/${shop.id}/ask-fix`, us, { fields: ["address"] });
  const address = "Visai kita g. 7, Kaunas";
  await call("POST", `/v1/organizations/${shop.id}/fix`, shop.cookie, { address });
  expect((await decide(shop.id, "approved", seen)).json().code).toBe("details_changed");
  expect((await decide(shop.id, "approved")).statusCode).toBe(200);
});

it("an email that fails does not undo what was saved, and we are told", async () => {
  const shop = await restaurant();
  const { sendReviewDecision, sendFixRequest } = ctx.mailer;
  const fail = async () => {
    throw new Error("no email today");
  };
  Object.assign(ctx.mailer, { sendReviewDecision: fail, sendFixRequest: fail });
  try {
    const url = `/v1/admin/organizations/${shop.id}/ask-fix`;
    const asked = await call("POST", url, us, { fields: ["phone"] });
    expect(asked.json()).toEqual({ fix: ["phone"], emailed: false });
    expect((await decide(shop.id, "approved")).json()).toMatchObject({ emailed: false });
  } finally {
    Object.assign(ctx.mailer, { sendReviewDecision, sendFixRequest });
  }
});

describe("a paused restaurant", () => {
  it("customers keep the order they have; nobody opens a new one", async () => {
    const shop = await restaurant();
    const branch = await branchOf(shop);
    await decide(shop.id, "approved");
    await call("POST", `/v1/branches/${branch}/orders`, shop.cookie, { number: "12" });
    const [qr] = await ctx.db
      .select({ code: schema.qrCodes.shortCode })
      .from(schema.qrCodes)
      .where(eq(schema.qrCodes.branchId, branch));
    const page = `/v1/public/branches/${qr?.code}`;
    await call("POST", `/v1/admin/organizations/${shop.id}/pause`, us, { paused: true });
    expect((await call("GET", page)).statusCode).toBe(200);
    const joined = await call("POST", `${page}/connect`, undefined, { number: "12" });
    expect(joined.statusCode, joined.body).toBe(200);
    const { token } = joined.json() as { token: string };
    const share = await call("POST", `/v1/public/orders/${token}/share`);
    const { ticket } = share.json() as { ticket: string };
    const friend = await call("POST", `${page}/connect`, undefined, { ticket });
    expect(friend.statusCode, friend.body).toBe(200);
    const fresh = await call("POST", `${page}/connect`, undefined, { number: "13" });
    expect(fresh.json().code).toBe("restaurant_paused");
  });

  it("takes no new orders, and finishes the open ones", async () => {
    const shop = await restaurant();
    const branch = await branchOf(shop);
    const pause = (paused: boolean) =>
      call("POST", `/v1/admin/organizations/${shop.id}/pause`, us, { paused });
    expect((await pause(true)).statusCode).toBe(404);
    await decide(shop.id, "approved");
    const add = (number: string) =>
      call("POST", `/v1/branches/${branch}/orders`, shop.cookie, { number });
    const order = (await add("12")).json() as { id: string };
    await pause(true);
    expect((await add("13")).json().code).toBe("restaurant_paused");
    expect((await call("POST", `/v1/orders/${order.id}/ready`, shop.cookie)).statusCode).toBe(202);
    const row = (await call("GET", "/v1/admin/restaurants", us)).json() as object[];
    expect(row.find((o) => (o as { id: string }).id === shop.id)).toMatchObject({
      paused: true,
      orders: 1,
      scanned: 0,
      fewScans: false,
      plan: "trial",
      daysLeft: 30,
      owners: [shop.email],
    });
    // The number bar finds the open one again, also straight to READY
    expect((await add("12")).statusCode).toBe(200);
    await pause(false);
    expect((await add("13")).statusCode).toBe(201);
  });
});

it("health says what was measured", async () => {
  const read = async () => (await call("GET", "/v1/admin/health", us)).json();
  const { db } = ctx;
  const shop = await restaurant();
  const branch = await branchOf(shop);
  await decide(shop.id, "approved");
  const url = `/v1/branches/${branch}/orders`;
  const order = (await call("POST", url, shop.cookie, { number: "21" })).json() as { id: string };

  const health = await read();
  expect(health.databaseMs).toBeGreaterThan(0);
  expect(Date.parse(health.lastOrderAt)).toBeGreaterThan(Date.now() - 60_000);
  expect(health.lastAlertAt).toBeNull();

  // A message nobody sent for two minutes
  const [event] = await db
    .select({ id: schema.orderEvents.id })
    .from(schema.orderEvents)
    .where(eq(schema.orderEvents.orderId, order.id));
  const [message] = await db
    .insert(schema.outbox)
    .values({
      orderId: order.id,
      eventId: event?.id ?? 0,
      kind: "order.ready",
      createdAt: new Date(Date.now() - 120_000),
    })
    .returning({ id: schema.outbox.id });
  expect((await read()).alertsOnTime).toBe(false);

  // Sent: it no longer counts. Other test files share this database and nothing sends their
  // messages here, so the oldest one still waiting says what the answer must be.
  const sent = { processedAt: new Date() };
  await db
    .update(schema.outbox)
    .set(sent)
    .where(eq(schema.outbox.id, message?.id ?? 0));
  const [oldest] = await db
    .select({ at: schema.outbox.createdAt })
    .from(schema.outbox)
    .where(isNull(schema.outbox.processedAt))
    .orderBy(schema.outbox.createdAt)
    .limit(1);
  const onTime = !oldest || Date.now() - oldest.at.getTime() < 60_000;
  expect((await read()).alertsOnTime).toBe(onTime);
});

describe("deleting a restaurant (decision 82)", () => {
  const remove = (id: string, name: string) =>
    call("POST", `/v1/admin/organizations/${id}/delete`, us, { name });
  const accountOf = (email: string) =>
    ctx.db.select().from(schema.user).where(eq(schema.user.email, email));

  it("only with its own name, and not while customers wait", async () => {
    const shop = await restaurant();
    const branch = await branchOf(shop);
    await decide(shop.id, "approved");
    expect((await remove(shop.id, "Another name")).json().code).toBe("other_name");
    await call("POST", `/v1/branches/${branch}/orders`, shop.cookie, { number: "12" });
    expect((await remove(shop.id, shop.name)).json().code).toBe("open_orders");
    expect((await call("GET", "/v1/branches", shop.cookie)).json()).toHaveLength(1);
    // Refused: it takes orders as before
    const next = await call("POST", `/v1/branches/${branch}/orders`, shop.cookie, { number: "13" });
    expect(next.statusCode, next.body).toBe(201);
    await ctx.db
      .update(schema.orders)
      .set({ status: "EXPIRED", closedAt: new Date() })
      .where(eq(schema.orders.branchId, branch));
    expect((await remove(shop.id, ` ${shop.name.toUpperCase()} `)).statusCode).toBe(200);
  });

  it("takes everything that says whose it was, and keeps the order history", async () => {
    const shop = await restaurant();
    const branch = await branchOf(shop);
    await decide(shop.id, "approved");
    const [qr] = await ctx.db
      .select()
      .from(schema.qrCodes)
      .where(eq(schema.qrCodes.branchId, branch));
    const order = (
      await call("POST", `/v1/branches/${branch}/orders`, shop.cookie, { number: "7" })
    ).json() as { id: string };
    await ctx.db
      .update(schema.orders)
      .set({ status: "EXPIRED", closedAt: new Date() })
      .where(eq(schema.orders.id, order.id));
    expect((await remove(shop.id, shop.name)).json()).toEqual({ deleted: true });

    const [org] = await ctx.db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.id, shop.id));
    expect(org).toMatchObject({
      name: "-",
      reviewStatus: "rejected",
      address: null,
      phone: null,
      websiteUrl: null,
      companyNumber: null,
    });
    const [place] = await ctx.db
      .select()
      .from(schema.branches)
      .where(eq(schema.branches.id, branch));
    expect(place).toMatchObject({ name: "-", slug: `deleted-${branch}` });
    expect((await call("GET", `/v1/public/branches/${qr?.shortCode}`)).statusCode).toBe(404);
    // The owner's account went with it, and so did their sign-in
    expect(await accountOf(shop.email)).toHaveLength(0);
    expect((await call("GET", "/v1/organizations", shop.cookie)).statusCode).toBe(401);
    const events = await ctx.db
      .select()
      .from(schema.orderEvents)
      .where(eq(schema.orderEvents.orderId, order.id));
    expect(events.length).toBeGreaterThan(0);
    const listed = (await call("GET", "/v1/admin/restaurants", us)).json() as { id: string }[];
    expect(listed.map((o) => o.id)).not.toContain(shop.id);
    expect((await remove(shop.id, "-")).statusCode).toBe(404);
    // A request that was already on its way writes nothing back
    await expect(stillThere(ctx.db, shop.id)).rejects.toMatchObject({ statusCode: 404 });
    const late = await ctx.db
      .update(schema.organizations)
      .set({ foodKind: "pizza" })
      .where(and(eq(schema.organizations.id, shop.id), notDeleted))
      .returning();
    expect(late).toHaveLength(0);
  });

  it("a delete that is refused leaves our own pause as it was", async () => {
    const shop = await restaurant();
    const branch = await branchOf(shop);
    await decide(shop.id, "approved");
    await call("POST", `/v1/branches/${branch}/orders`, shop.cookie, { number: "9" });
    const at = new Date("2026-01-02T03:04:05Z");
    const org = eq(schema.organizations.id, shop.id);
    await ctx.db.update(schema.organizations).set({ pausedAt: at }).where(org);
    expect((await remove(shop.id, shop.name)).statusCode).toBe(409);
    const [after] = await ctx.db.select().from(schema.organizations).where(org);
    expect(after?.pausedAt).toEqual(at);
  });

  it("an account with another restaurant stays, and so does ours", async () => {
    const shop = await restaurant();
    const second = (
      await call("POST", "/v1/organizations", shop.cookie, {
        ...BUSINESS,
        name: `Kita ${unique()}`,
        country: "LT",
        address: `Kita g. ${unique()}, Kaunas`,
        companyNumber: String(300_000_000 + Math.floor(Math.random() * 99_999_999)),
      })
    ).json() as { id: string };
    expect((await remove(shop.id, shop.name)).statusCode).toBe(200);
    expect(await accountOf(shop.email)).toHaveLength(1);
    const left = (await call("GET", "/v1/organizations", shop.cookie)).json() as { id: string }[];
    expect(left.map((o) => o.id)).toEqual([second.id]);

    const ours = (
      await call("POST", "/v1/organizations", us, {
        ...BUSINESS,
        name: `Mūsų ${unique()}`,
        country: "LT",
        address: `Mūsų g. ${unique()}, Vilnius`,
        companyNumber: String(300_000_000 + Math.floor(Math.random() * 99_999_999)),
      })
    ).json() as { id: string; name: string };
    expect((await remove(ours.id, ours.name)).statusCode).toBe(200);
    expect(await accountOf(ADMIN)).toHaveLength(1);
  });

  it("a restaurant that never paid has no payments", async () => {
    const shop = await restaurant();
    const url = `/v1/admin/organizations/${shop.id}`;
    expect((await call("GET", `${url}/payments`, us)).json()).toEqual({ payments: [] });
    const bad = { payment: "../customers/cus_1", cents: 1, stop: false };
    expect((await call("POST", `${url}/refund`, us, bad)).statusCode).toBe(400);
  });
});
