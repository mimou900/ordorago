// Choosing a plan and adding a card (decision 71): nothing is charged before we approve and the
// free days are over, and only Stripe's signed word changes what a restaurant has.
import { createHmac, randomUUID } from "node:crypto";
import { eq, schema } from "@ordorago/db";
import { createBilling } from "../src/billing.ts";
import { decideReview } from "../src/review.ts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fakeStripe } from "./fake-stripe.ts";
import { BUSINESS, WEB_URL, buildTestApp, freshIp, signIn, type TestContext } from "./helpers.ts";

const SECRET = "whsec_test_only";
const DAY = 24 * 60 * 60 * 1000;
let ctx: TestContext;
let stripe: Awaited<ReturnType<typeof fakeStripe>>;
let billing: ReturnType<typeof createBilling>;
beforeAll(async () => {
  stripe = await fakeStripe();
  const env = {
    STRIPE_SECRET_KEY: "sk_test_fake",
    STRIPE_WEBHOOK_SECRET: SECRET,
    STRIPE_API_URL: stripe.url,
  };
  ctx = await buildTestApp({ env });
  billing = createBilling({ env: { ...env, WEB_URL }, db: ctx.db, log: { error: () => {} } });
});
afterAll(async () => {
  await ctx.close();
  await stripe.close();
});

const call = (method: "GET" | "POST", url: string, cookie?: string, payload?: object) =>
  ctx.app.inject({
    method,
    url,
    remoteAddress: freshIp(),
    headers: { origin: WEB_URL, ...(cookie ? { cookie } : {}) },
    ...(payload ? { payload } : {}),
  });

function hook(
  type: string,
  object: object,
  options: { id?: string; secret?: string; at?: number; livemode?: boolean } = {},
) {
  const payload = JSON.stringify({
    id: options.id ?? `evt_${randomUUID()}`,
    type,
    livemode: options.livemode ?? false,
    data: { object },
  });
  const t = Math.floor((options.at ?? Date.now()) / 1000);
  const v1 = createHmac("sha256", options.secret ?? SECRET)
    .update(`${t}.${payload}`)
    .digest("hex");
  return ctx.app.inject({
    method: "POST",
    url: "/v1/stripe/webhook",
    remoteAddress: freshIp(),
    headers: { "content-type": "application/json", "stripe-signature": `t=${t},v1=${v1}` },
    payload,
  });
}

async function shop() {
  const { cookie } = await signIn(ctx, `owner-${randomUUID()}@example.com`);
  const id = (
    await call("POST", "/v1/organizations", cookie, {
      ...BUSINESS,
      name: "Kebabinė",
      country: "LT",
      companyNumber: String(300_000_000 + Math.floor(Math.random() * 99_999_999)),
      address: `Testo g. ${Math.floor(Math.random() * 1e9)}, Vilnius`,
    })
  ).json().id as string;
  const org = async () =>
    (
      await ctx.db.select().from(schema.organizations).where(eq(schema.organizations.id, id))
    )[0] as typeof schema.organizations.$inferSelect;
  const url = `/v1/organizations/${id}/billing`;
  return {
    id,
    cookie,
    url,
    org,
    choose: async (plan: string, term: string, freeDays?: boolean) =>
      call("POST", url, cookie, {
        plan,
        term,
        // What the page would say, unless a test says otherwise
        freeDays: freeDays ?? (await call("GET", url, cookie)).json().freeDays,
      }),
    read: async () => (await call("GET", url, cookie)).json(),
    cancel: () => call("POST", `${url}/cancel`, cookie),
    addCard: async (options = {}) => {
      const customer = (await org()).stripeCustomerId as string;
      return hook(
        "checkout.session.completed",
        { mode: "setup", customer, setup_intent: `seti_${customer}` },
        options,
      );
    },
    decide: (decision: "approved" | "rejected" = "approved") =>
      decideReview({
        seenAt: undefined,
        db: ctx.db,
        mailer: ctx.mailer,
        webUrl: WEB_URL,
        orgId: id,
        decision,
        settle: billing.settle,
      }),
    items: async () => {
      const customer = (await org()).stripeCustomerId;
      return [...stripe.items.values()].filter((i) => i["customer"] === customer);
    },
    subs: async () => stripe.of((await org()).stripeCustomerId ?? "nobody"),
    /** Stripe took the first payment, or it failed. */
    becomes: async (status: string) => {
      const customer = (await org()).stripeCustomerId as string;
      const sub = stripe.of(customer).at(-1);
      if (sub) sub.status = status;
      if (sub && status === "active") stripe.paid.add(sub.id);
      expect((await hook("customer.subscription.updated", { customer })).statusCode).toBe(200);
    },
  };
}

describe("a plan chosen while signing up", () => {
  it("charges nothing until we approve and the free days are over", async () => {
    const s = await shop();
    expect(await s.read()).toMatchObject({ ready: true, freeDays: true, chosen: null });
    const { url } = (await s.choose("pro", "month")).json();
    expect(url).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    expect(stripe.calls.at(-1)?.params).toMatchObject({ mode: "setup", client_reference_id: s.id });

    expect((await s.addCard()).statusCode).toBe(200);
    expect(await s.read()).toMatchObject({
      chosen: { plan: "pro", term: "month" },
      card: { brand: "visa", last4: "4242" },
      paying: false,
      due: false,
    });
    expect(await s.subs()).toHaveLength(0);

    await s.decide();
    const [sub] = await s.subs();
    expect(sub?.status).toBe("trialing");
    const { trialEndsAt } = await s.org();
    expect(sub?.trial_end).toBe(Math.floor((trialEndsAt?.getTime() ?? 0) / 1000));
    expect((await s.org()).plan).toBe("trial");
    const made = stripe.calls.findLast((c) => c.path === "/subscriptions" && c.method === "POST");
    expect(made?.params).toMatchObject({
      "items[0][price_data][unit_amount]": "3900",
      "items[0][price_data][recurring][interval]": "month",
    });

    await s.becomes("active");
    expect((await s.org()).plan).toBe("pro");
    expect(await s.read()).toMatchObject({ paying: true });
    expect((await s.choose("own", "year")).json().code).toBe("already_paying");
  });

  it("two years: 24 months paid, 27 covered, then a year at a time", async () => {
    const s = await shop();
    await s.choose("own", "two-years");
    await s.addCard();
    await s.decide();
    const params = stripe.calls.findLast((c) => c.path === "/subscription_schedules")?.params ?? {};
    expect(params).toMatchObject({
      "phases[0][items][0][price_data][unit_amount]": String(59 * 24 * 100),
      "phases[0][items][0][price_data][recurring][interval_count]": "27",
      "phases[1][items][0][price_data][unit_amount]": String(79 * 12 * 100),
      "phases[1][items][0][price_data][recurring][interval]": "year",
      end_behavior: "release",
    });
    await s.becomes("active");
    expect((await s.org()).plan).toBe("own");
    // Cancelling keeps the time they paid for
    expect((await s.cancel()).json()).toMatchObject({ cancelled: true, paying: true });
    expect((await s.subs())[0]).toMatchObject({ cancel_at_period_end: true, status: "active" });
    await s.becomes("canceled");
    expect((await s.org()).plan).toBe("trial");
  });

  it("the design is charged once, with the first payment, and never after a change of mind", async () => {
    const s = await shop();
    await s.choose("own", "month");
    await s.addCard();
    await s.decide();
    expect(await s.items()).toMatchObject([{ amount: "29000", of: (await s.subs())[0]?.id }]);
    // Looked at again and again, it stays there once; so does what ORDORAGO added by hand
    stripe.items.set("ii_hand", {
      id: "ii_hand",
      customer: (await s.org()).stripeCustomerId ?? "",
    });
    await billing.settle(s.id);
    await billing.settle(s.id);
    expect((await s.items()).map((i) => i["amount"])).toEqual(["29000", undefined]);
    stripe.items.delete("ii_hand");
    // Another plan during the free days: the card is known, the old one is gone
    expect((await s.choose("pro", "year")).json()).toEqual({ url: null });
    expect(await s.items()).toHaveLength(0);
    expect((await s.subs()).map((x) => x.status)).toEqual(["canceled", "trialing"]);
    expect((await s.cancel()).json()).toMatchObject({ cancelled: true, periodEndsAt: null });
    expect((await s.subs()).every((x) => x.status === "canceled")).toBe(true);
    // Coming back works, and starts again
    await s.choose("pro", "year");
    expect((await s.subs()).at(-1)?.status).toBe("trialing");
  });

  it("many branches: we call them, no card is asked", async () => {
    const s = await shop();
    expect((await s.choose("multi", "year")).json()).toEqual({ url: null });
    expect((await s.org()).stripeCustomerId).toBeNull();
  });
});

describe("when something goes wrong", () => {
  it("a later payment that fails keeps the plan; when Stripe gives up it is Free", async () => {
    const s = await shop();
    await s.choose("pro", "year");
    await s.addCard();
    await s.decide();
    await ctx.db
      .update(schema.organizations)
      .set({ trialEndsAt: new Date(Date.now() - DAY) })
      .where(eq(schema.organizations.id, s.id));
    // The very first payment fails: a plan nobody paid for is not given
    await s.becomes("past_due");
    expect((await s.org()).plan).toBe("trial");
    await s.becomes("active");
    await s.becomes("past_due");
    expect((await s.org()).plan).toBe("pro");
    expect(await s.read()).toMatchObject({ paying: true, paymentFailed: true });
    await s.becomes("canceled");
    expect(await s.org()).toMatchObject({ plan: "free", reviewStatus: "approved" });
    // Their old choice never starts a second subscription by itself
    await s.read();
    expect(await s.subs()).toHaveLength(1);
  });

  it("promised free days they had before: nothing starts, they choose again", async () => {
    const s = await shop();
    await s.choose("pro", "month");
    await s.addCard();
    // Found to be a returning restaurant only when we approve it
    const [first] = (await ctx.db
      .insert(schema.organizations)
      .values({ name: "First", country: "LT", trialEndsAt: new Date() })
      .returning()) as [typeof schema.organizations.$inferSelect];
    await ctx.db
      .update(schema.organizations)
      .set({ earlierOrgId: first.id })
      .where(eq(schema.organizations.id, s.id));
    await s.decide();
    expect((await s.org()).plan).toBe("free");
    expect(await s.subs()).toHaveLength(0);
    // Told "no free days" this time
    expect(await s.read()).toMatchObject({ freeDays: false });
    await s.choose("pro", "month");
    expect(await s.subs()).toHaveLength(1);
  });

  it("a refused restaurant is never charged", async () => {
    const s = await shop();
    await s.choose("pro", "month");
    await s.addCard();
    await s.decide();
    await s.decide("rejected");
    expect((await s.subs()).map((x) => x.status)).toEqual(["canceled"]);
  });

  it("Stripe away while we approve: the decision stands, the next visit starts the plan", async () => {
    const s = await shop();
    await s.choose("pro", "month");
    await s.addCard();
    stripe.setDown(true);
    expect(await s.decide()).toMatchObject({ settled: false });
    expect((await s.read()).due).toBe(true);
    expect((await call("POST", `${s.url}/portal`, s.cookie)).json().code).toBe(
      "payments_unavailable",
    );
    stripe.setDown(false);
    expect((await s.read()).due).toBe(false);
    expect(await s.subs()).toHaveLength(1);
  });

  // Every place where the answer can get lost between Stripe doing it and us hearing of it
  it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])(
    "an answer lost after %i calls: cancelling still leaves nothing to charge",
    async (answers) => {
      const s = await shop();
      await s.choose("own", "month");
      await s.addCard();
      stripe.loseAfter(answers);
      await s.decide();
      stripe.loseAfter(Infinity);
      expect((await s.cancel()).statusCode).toBe(200);
      expect((await s.subs()).every((x) => x.status === "canceled")).toBe(true);
      expect(await s.items()).toHaveLength(0);
    },
  );

  it.each([0, 2, 4, 6, 8, 10, 12, 14])(
    "changing the plan, lost after %i calls: one plan in the end, the one they chose last",
    async (answers) => {
      const s = await shop();
      await s.choose("pro", "month");
      await s.addCard();
      await s.decide();
      const { freeDays } = await s.read();
      stripe.loseAfter(answers);
      const changed = await s.choose("own", "month", freeDays);
      stripe.loseAfter(Infinity);
      if (changed.statusCode === 200) expect(changed.json()).toEqual({ url: null });
      const { chosen } = await s.read();
      const alive = (await s.subs()).filter((x) => x.status !== "canceled");
      expect(alive.map((x) => x.metadata["for"])).toEqual([`${chosen.plan}:${chosen.term}`]);
      expect(await s.items()).toHaveLength(chosen.plan === "own" ? 1 : 0);
    },
  );

  it("refused while Stripe is away: its next event ends the plan", async () => {
    const s = await shop();
    await s.choose("pro", "month");
    await s.addCard();
    await s.decide();
    stripe.setDown(true);
    expect(await s.decide("rejected")).toMatchObject({ settled: false });
    stripe.setDown(false);
    const customer = (await s.org()).stripeCustomerId;
    await hook("customer.subscription.trial_will_end", { customer });
    expect((await s.subs()).map((x) => x.status)).toEqual(["canceled"]);
  });

  it("cancelling a paid plan while Stripe is away: said only once it is sure", async () => {
    const s = await shop();
    await s.choose("pro", "month");
    await s.addCard();
    await s.decide();
    await s.becomes("active");
    stripe.setDown(true);
    expect((await s.cancel()).json().code).toBe("payments_unavailable");
    stripe.setDown(false);
    // Their next visit finishes it
    expect(await s.read()).toMatchObject({ cancelled: true, due: false });
    expect((await s.subs())[0]).toMatchObject({ status: "active", cancel_at_period_end: true });
  });

  it("cancelled on the last free day while Stripe is away: never charged", async () => {
    const s = await shop();
    await s.choose("own", "year");
    await s.addCard();
    await s.decide();
    stripe.setDown(true);
    expect((await s.cancel()).statusCode).toBe(502);
    // Not sure yet, so not said, and the button stays
    expect(await s.read()).toMatchObject({ cancelled: false, due: true });
    stripe.setDown(false);
    // Nobody came back: the free days ended, and nothing was paid yet
    const [sub] = await s.subs();
    if (sub) sub.status = "active";
    await billing.settle(s.id);
    expect((await s.subs()).map((x) => x.status)).toEqual(["canceled"]);
    expect(await s.read()).toMatchObject({ cancelled: true, due: false });
  });

  it("a returning restaurant with a new owner we checked: the free days count", async () => {
    const s = await shop();
    const [first] = await ctx.db
      .insert(schema.organizations)
      .values({ name: "First", country: "LT", trialEndsAt: new Date() })
      .returning();
    await ctx.db
      .update(schema.organizations)
      .set({ earlierOrgId: first?.id ?? null })
      .where(eq(schema.organizations.id, s.id));
    await s.choose("pro", "month");
    await s.addCard();
    await decideReview({
      seenAt: undefined,
      db: ctx.db,
      mailer: ctx.mailer,
      webUrl: WEB_URL,
      orgId: s.id,
      decision: "approved",
      newOwner: true,
      settle: billing.settle,
    });
    const days = (((await s.subs())[0]?.trial_end ?? 0) * 1000 - Date.now()) / DAY;
    expect(Math.round(days)).toBe(30);
  });

  it("cancel and choose at the same moment: Stripe matches what the page says", async () => {
    const s = await shop();
    await s.choose("pro", "month");
    await s.addCard();
    await s.decide();
    await Promise.all([s.choose("own", "year", true), s.cancel()]);
    const alive = (await s.subs()).filter((x) => x.status !== "canceled");
    expect(alive).toHaveLength((await s.read()).cancelled ? 0 : 1);
  });

  it("to many branches during the free days: the old plan is not charged", async () => {
    const s = await shop();
    await s.choose("pro", "month");
    await s.addCard();
    await s.decide();
    expect((await s.choose("multi", "year")).json()).toEqual({ url: null });
    expect((await s.subs()).map((x) => x.status)).toEqual(["canceled"]);
  });

  it("the page said €0 today and it is no longer so: nothing is kept", async () => {
    const s = await shop();
    await ctx.db
      .update(schema.organizations)
      .set({ plan: "free" })
      .where(eq(schema.organizations.id, s.id));
    const late = await s.choose("pro", "month", true);
    expect(late.statusCode).toBe(409);
    expect(late.json().code).toBe("terms_changed");
    expect((await s.read()).chosen).toBeNull();
  });

  it("a card that comes after the free days ended starts nothing by itself", async () => {
    const s = await shop();
    await s.choose("pro", "month");
    await s.decide();
    await ctx.db
      .update(schema.organizations)
      .set({ trialEndsAt: new Date(Date.now() - DAY) })
      .where(eq(schema.organizations.id, s.id));
    await s.addCard();
    expect(await s.subs()).toHaveLength(0);
  });

  it("paid a minute ago, before we heard of it: no second plan", async () => {
    const s = await shop();
    await s.choose("pro", "month");
    await s.addCard();
    await s.decide();
    const [sub] = await s.subs();
    if (sub) sub.status = "active";
    expect((await s.choose("own", "year")).json().code).toBe("already_paying");
    expect((await s.read()).chosen).toEqual({ plan: "pro", term: "month" });
  });

  it("another card, chosen on Stripe's page", async () => {
    const s = await shop();
    await s.choose("pro", "month");
    await s.addCard();
    const id = (await s.org()).stripeCustomerId as string;
    stripe.cards.set(id, "pm_other_1881");
    await hook("customer.updated", { id });
    expect((await s.read()).card).toEqual({ brand: "visa", last4: "1881" });
  });

  it("many clicks at once hold no database connection while Stripe answers", async () => {
    const s = await shop();
    await s.choose("pro", "month");
    await s.addCard();
    await s.decide();
    const clicks = Array.from({ length: 15 }, () => s.cancel());
    // Everybody else is served meanwhile
    expect(
      (await ctx.app.inject({ method: "GET", url: "/v1/public/branches/aaaaaaaa" })).statusCode,
    ).toBe(404);
    for (const res of await Promise.all(clicks)) expect([200, 409]).toContain(res.statusCode);
  });

  it("settling twice at the same moment makes one subscription", async () => {
    const s = await shop();
    await s.choose("pro", "month");
    await s.addCard();
    await Promise.all([s.decide(), s.read(), s.read(), billing.settle(s.id)]);
    expect(await s.subs()).toHaveLength(1);
  });
});

describe("who may do what", () => {
  it("owners only; outsiders learn nothing", async () => {
    const s = await shop();
    const other = await shop();
    const choice = { plan: "pro", term: "month", freeDays: true };
    for (const [method, url, body] of [
      ["GET", s.url, undefined],
      ["POST", s.url, choice],
      ["POST", `${s.url}/cancel`, undefined],
      ["POST", `${s.url}/portal`, undefined],
    ] as const) {
      expect((await call(method, url, undefined, body)).statusCode).toBe(401);
      expect((await call(method, url, other.cookie, body)).statusCode).toBe(404);
      const { cookie, userId } = await signIn(ctx, `manager-${randomUUID()}@example.com`);
      await ctx.db
        .insert(schema.memberships)
        .values({ userId, orgId: s.id, role: "manager", branchIds: [] });
      expect((await call(method, url, cookie, body)).statusCode).toBe(403);
    }
    // Nobody names a price, or another's customer
    expect((await call("POST", s.url, s.cookie, { ...choice, amount: 1 })).statusCode).toBe(400);
  });

  it("the card page: only once there is a customer", async () => {
    const s = await shop();
    expect((await call("POST", `${s.url}/portal`, s.cookie)).statusCode).toBe(404);
    await s.choose("pro", "month");
    expect((await call("POST", `${s.url}/portal`, s.cookie)).json().url).toMatch(
      /^https:\/\/billing\.stripe\.com\//,
    );
  });

  it("only what Stripe signed, now, in the same mode", async () => {
    const s = await shop();
    await s.choose("pro", "month");
    expect((await s.addCard({ secret: "whsec_wrong" })).statusCode).toBe(400);
    expect((await s.addCard({ at: Date.now() - 6 * 60 * 1000 })).statusCode).toBe(400);
    const unsigned = await call("POST", "/v1/stripe/webhook", undefined, { id: "evt_1" });
    expect(unsigned.statusCode).toBe(400);
    expect((await s.addCard({ livemode: true })).statusCode).toBe(200);
    expect((await s.read()).card).toBeNull();
    const id = `evt_${randomUUID()}`;
    await s.addCard({ id });
    const before = stripe.calls.length;
    expect((await s.addCard({ id })).statusCode).toBe(200);
    expect(stripe.calls.length).toBe(before);
  });
});

describe("without Stripe keys", () => {
  it("keeps the choice, asks for no card, and has no webhook", async () => {
    const off = await buildTestApp();
    try {
      const { cookie } = await signIn(off, `owner-${randomUUID()}@example.com`);
      const at = (method: "GET" | "POST", url: string, payload?: object) =>
        off.app.inject({
          method,
          url,
          remoteAddress: freshIp(),
          headers: { origin: WEB_URL, cookie },
          ...(payload ? { payload } : {}),
        });
      const id = (
        await at("POST", "/v1/organizations", {
          ...BUSINESS,
          address: `Kita g. ${Math.floor(Math.random() * 1e9)}, Kaunas`,
          name: "Off",
          country: "LT",
        })
      ).json().id as string;
      const url = `/v1/organizations/${id}/billing`;
      expect((await at("POST", url, { plan: "own", term: "year", freeDays: true })).json()).toEqual(
        { url: null },
      );
      expect((await at("GET", url)).json()).toMatchObject({
        ready: false,
        chosen: { plan: "own", term: "year" },
      });
      expect((await at("POST", `${url}/portal`)).json().code).toBe("payments_off");
      expect((await at("POST", "/v1/stripe/webhook", {})).statusCode).toBe(404);
    } finally {
      await off.close();
    }
  });
});

describe("money back and closing (decision 82)", () => {
  /** A restaurant that paid its first month. */
  async function payer() {
    const s = await shop();
    await s.choose("pro", "month");
    await s.addCard();
    await s.decide();
    await s.becomes("active");
    const customer = (await s.org()).stripeCustomerId as string;
    return { ...s, customer, charge: stripe.charge(customer, 3900) };
  }
  const refund = (orgId: string, payment: string, cents: number, stop: boolean) =>
    billing.refund(orgId, { payment, cents, stop });

  it("refund only: the money goes back, the plan goes on", async () => {
    const s = await payer();
    expect(await billing.payments(s.id)).toMatchObject([
      { id: s.charge.id, cents: 3900, refundedCents: 0, currency: "eur" },
    ]);
    await refund(s.id, s.charge.id, 3900, false);
    expect(s.charge.amount_refunded).toBe(3900);
    expect((await s.org()).plan).toBe("pro");
    expect((await s.subs())[0]?.status).toBe("active");
    await expect(refund(s.id, s.charge.id, 3900, false)).rejects.toMatchObject({
      code: "already_refunded",
    });
  });

  it("refund and stop: the plan ends now and never starts again by itself", async () => {
    const s = await payer();
    await refund(s.id, s.charge.id, 3900, true);
    expect(s.charge.amount_refunded).toBe(3900);
    expect((await s.subs()).map((x) => x.status)).toEqual(["canceled"]);
    // What is left of the free days, else Free: not Pro any more
    expect((await s.org()).plan).not.toBe("pro");
    await billing.settle(s.id);
    expect(await s.subs()).toHaveLength(1);
  });

  it("stopped halfway: asking again gives nothing back twice and ends the plan", async () => {
    const s = await payer();
    await refund(s.id, s.charge.id, 3900, false);
    await refund(s.id, s.charge.id, 3900, true);
    expect(s.charge.amount_refunded).toBe(3900);
    expect((await s.subs()).map((x) => x.status)).toEqual(["canceled"]);
  });

  it("the plan ends before the money goes back, so a lost answer never charges again", async () => {
    const s = await payer();
    const before = stripe.calls.length;
    await refund(s.id, s.charge.id, 3900, true);
    const order = stripe.calls.slice(before).map((c) => `${c.method} ${c.path.split("/")[1]}`);
    expect(order.indexOf("DELETE subscriptions")).toBeLessThan(order.indexOf("POST refunds"));
    await refund(s.id, s.charge.id, 0, true);
    expect(s.charge.amount_refunded).toBe(3900);
  });

  it("two taps together give it back once", async () => {
    const s = await payer();
    const both = await Promise.allSettled([
      refund(s.id, s.charge.id, 3900, false),
      refund(s.id, s.charge.id, 3900, false),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(s.charge.amount_refunded).toBe(3900);
  });

  it("never another restaurant's payment, nor another amount than was shown", async () => {
    const s = await payer();
    const other = await payer();
    await expect(refund(s.id, other.charge.id, 3900, true)).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(refund(s.id, s.charge.id, 100, true)).rejects.toMatchObject({
      code: "amount_changed",
    });
    expect(other.charge.amount_refunded + s.charge.amount_refunded).toBe(0);
    expect((await s.org()).plan).toBe("pro");
  });

  it("closing ends the plan and forgets the card; again is fine", async () => {
    const s = await payer();
    expect(await billing.close(s.id)).toBe(s.customer);
    expect((await s.subs()).map((x) => x.status)).toEqual(["canceled"]);
    expect(stripe.gone.has(s.customer)).toBe(true);
    expect(await billing.close(s.id)).toBe(s.customer);
  });

  it("without Stripe's key, a restaurant known there can't be closed", async () => {
    const s = await payer();
    const off = createBilling({
      env: { STRIPE_API_URL: stripe.url, WEB_URL },
      db: ctx.db,
      log: { error: () => {} },
    });
    await expect(off.close(s.id)).rejects.toMatchObject({ code: "payments_off" });
  });
});
