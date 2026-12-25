// The 30 free days, a restaurant that comes back, and the order count (decision 64).
import { eq, insertOrder, schema } from "@ordorago/db";
import { serviceDateFor } from "@ordorago/shared/service-date";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decideReview, listPending } from "../src/review.ts";
import { BUSINESS, WEB_URL, buildTestApp, freshIp, signIn, type TestContext } from "./helpers.ts";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await buildTestApp();
});
afterAll(() => ctx.close());

let n = 0;
const unique = () => `${Date.now().toString(36)}t${(n += 1)}`;
/** A company nobody else in this file has. */
const company = () => String(300_000_000 + Math.floor(Math.random() * 99_999_999));
const place = () => `Testo g. ${Math.floor(Math.random() * 1e6)}a, Vilnius ${unique()}`;
const call = (method: "GET" | "POST", url: string, cookie?: string, payload?: object) =>
  ctx.app.inject({
    method,
    url,
    remoteAddress: freshIp(),
    headers: { origin: WEB_URL, ...(cookie ? { cookie } : {}) },
    ...(payload ? { payload } : {}),
  });

async function signUp(details: object = {}) {
  const { cookie } = await signIn(ctx, `owner-${unique()}@example.com`);
  const res = await call("POST", "/v1/organizations", cookie, {
    ...BUSINESS,
    name: "Kebabin\u0117",
    country: "lt",
    companyNumber: company(),
    address: place(),
    ...details,
  });
  expect(res.statusCode, res.body).toBe(201);
  const org = res.json() as { id: string; returning: boolean };
  return {
    cookie,
    org,
    look: async () =>
      ((await call("GET", "/v1/organizations", cookie)).json() as object[])[0] as {
        plan: { plan: string; daysLeft: number | null };
        returning: boolean;
      },
    start: (as: string) => call("POST", `/v1/organizations/${org.id}/start`, cookie, { as }),
  };
}
const decide = (orgId: string, decision: "approved" | "rejected" = "approved", newOwner = false) =>
  decideReview({ db: ctx.db, mailer: ctx.mailer, webUrl: WEB_URL, orgId, decision, newOwner });

describe("the free days", () => {
  it("start when we approve, once", async () => {
    const shop = await signUp();
    expect((await shop.look()).plan).toMatchObject({ plan: "new", daysLeft: null });
    await decide(shop.org.id);
    expect((await shop.look()).plan).toMatchObject({ plan: "trial", daysLeft: 30 });
    const ends = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
    await ctx.db
      .update(schema.organizations)
      .set({ trialEndsAt: ends })
      .where(eq(schema.organizations.id, shop.org.id));
    await decide(shop.org.id, "rejected");
    await decide(shop.org.id);
    expect((await shop.look()).plan.daysLeft).toBe(5);
  });

  it("a restaurant from before the plans keeps what it has", async () => {
    const shop = await signUp();
    await ctx.db
      .update(schema.organizations)
      .set({ plan: "pilot" })
      .where(eq(schema.organizations.id, shop.org.id));
    await decide(shop.org.id);
    expect((await shop.look()).plan).toEqual({
      plan: "pilot",
      daysLeft: null,
      trialOver: false,
      limit: null,
    });
  });
});

describe("a restaurant that comes back", () => {
  it("is known by its company number, and starts on Free", async () => {
    const companyNumber = company();
    await decide((await signUp({ companyNumber })).org.id);
    const again = await signUp({ companyNumber: `LT ${companyNumber}` });
    expect(again.org.returning).toBe(true);
    // Nothing about the earlier account: not its id, name or address
    expect(JSON.stringify(again.org)).not.toContain("earlier");
    expect((await again.start("free")).json()).toMatchObject({
      returning: false,
      plan: { plan: "free", limit: { orders: 300, per: "month" } },
    });
    expect((await again.start("new-owner")).json().code).toBe("already_started");
    await decide(again.org.id);
    expect((await again.look()).plan.plan).toBe("free");
  });

  it("is known by its address; a new owner we checked gets the free days", async () => {
    const address = place();
    await decide((await signUp({ address })).org.id);
    const again = await signUp({ address: address.toUpperCase() });
    expect((await again.look()).returning).toBe(true);
    expect((await again.start("new-owner")).json().returning).toBe(false);
    await decide(again.org.id, "approved", true);
    expect((await again.look()).plan.plan).toBe("trial");
    // Saying so is not enough
    const claims = await signUp({ address });
    await claims.start("new-owner");
    await decide(claims.org.id);
    expect((await claims.look()).plan.plan).toBe("free");
  });

  it("two accounts waiting at the same time get the free days once", async () => {
    const companyNumber = company();
    const [a, b] = [await signUp({ companyNumber }), await signUp({ companyNumber })];
    expect(b.org.returning).toBe(false);
    // The same number, said to be in another country: only a hint for us
    const c = await signUp({ companyNumber, country: "LV" });
    await Promise.all([decide(a.org.id), decide(b.org.id)]);
    const plans = [(await a.look()).plan.plan, (await b.look()).plan.plan];
    expect(plans.sort()).toEqual(["free", "trial"]);
    const listed = (await listPending(ctx.db)).find((o) => o.id === c.org.id);
    expect(listed).toMatchObject({ earlierOrgId: null });
    expect([a.org.id, b.org.id]).toContain(listed?.similarOrgId);
  });

  it("a match found after signing up is shown before we decide", async () => {
    const companyNumber = company();
    const [a, b] = [await signUp({ companyNumber }), await signUp({ companyNumber })];
    await decide(a.org.id);
    const listed = (await listPending(ctx.db)).find((o) => o.id === b.org.id);
    expect(listed?.earlierOrgId).toBe(a.org.id);
  });

  it("only its owner can say so, and only when asked", async () => {
    const shop = await signUp();
    expect((await shop.start("free")).json().code).toBe("already_started");
    const other = await signUp();
    const url = `/v1/organizations/${shop.org.id}/start`;
    expect((await call("POST", url, other.cookie, { as: "free" })).statusCode).toBe(404);
    expect((await call("POST", url, undefined, { as: "free" })).statusCode).toBe(401);
  });
});

describe("the order count", () => {
  async function counting() {
    const shop = await signUp();
    const { id } = (
      await call("POST", `/v1/organizations/${shop.org.id}/branches`, shop.cookie, {
        name: "Vilnius",
        slug: `vilnius-${unique()}`,
        timezone: "Europe/Vilnius",
        defaultLocale: "lt",
        pickupText: "Prie prekystalio",
        settings: { languages: ["lt"], numberFormat: { kind: "range", min: 1, max: 999 } },
      })
    ).json() as { id: string };
    await decide(shop.org.id);
    const hour = 60 * 60 * 1000;
    await ctx.db
      .update(schema.branches)
      .set({ liveAt: new Date(Date.now() - hour) })
      .where(eq(schema.branches.id, id));
    let number = 0;
    const add = async (confirmedAt: Date | null) => {
      const now = new Date();
      const { order } = await insertOrder(ctx.db, {
        branchId: id,
        number: String((number += 1)).padStart(3, "0"),
        serviceDate: serviceDateFor("Europe/Vilnius", now),
        source: "staff",
        actor: { kind: "staff", userId: "test" },
        now,
      });
      await ctx.db.update(schema.orders).set({ confirmedAt }).where(eq(schema.orders.id, order.id));
    };
    const count = async (cookie?: string) => call("GET", `/v1/branches/${id}/count`, cookie);
    return { shop, id, add, count, hour };
  }

  it("counts what customers confirmed, not staff's numbers or test orders", async () => {
    const { shop, add, count, hour } = await counting();
    await add(new Date());
    await add(new Date());
    await add(null);
    await add(new Date(Date.now() - 2 * hour));
    expect((await count(shop.cookie)).json()).toMatchObject({
      orders: 2,
      plan: "trial",
      limit: { orders: 100, per: "day" },
    });
    await ctx.db
      .update(schema.organizations)
      .set({ plan: "free" })
      .where(eq(schema.organizations.id, shop.org.id));
    expect((await count(shop.cookie)).json()).toMatchObject({
      orders: 2,
      limit: { orders: 300, per: "month" },
    });
  });

  it("is for the owner", async () => {
    const { count, shop, id } = await counting();
    // Not for a manager: on Free it adds up locations they do not run
    const { cookie, userId } = await signIn(ctx, `manager-${unique()}@example.com`);
    await ctx.db
      .insert(schema.memberships)
      .values({ userId, orgId: shop.org.id, role: "manager", branchIds: [id] });
    expect((await count(cookie)).statusCode).toBe(403);
    expect((await count()).statusCode).toBe(401);
    expect((await count((await signUp()).cookie)).statusCode).toBe(404);
  });
});
