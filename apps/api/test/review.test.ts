// Restaurant review (decision 49): a new restaurant sends its business details, waits as
// "pending", and can't set up tablets or take orders until ORDORAGO approves it.
import { ensureCounterCode, eq, schema } from "@ordorago/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decideReview, listPending, reviewLocale } from "../src/review.ts";
import { BUSINESS, WEB_URL, buildTestApp, freshIp, signIn, type TestContext } from "./helpers.ts";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await buildTestApp();
});
afterAll(async () => {
  await ctx.close();
});

let n = 0;
const unique = () => `${Date.now().toString(36)}${(n += 1)}`;

function call(
  method: "GET" | "POST" | "PATCH",
  url: string,
  options: { cookie?: string; payload?: unknown; headers?: Record<string, string> } = {},
) {
  return ctx.app.inject({
    method,
    url,
    remoteAddress: freshIp(),
    headers: {
      origin: WEB_URL,
      ...(options.cookie ? { cookie: options.cookie } : {}),
      ...options.headers,
    },
    ...(options.payload === undefined ? {} : { payload: options.payload as object }),
  });
}

/** The first location, as the sign-up page sends it (decision 88). */
const firstBranch = () => ({
  name: "Kepykla",
  slug: `vilnius-${unique()}`,
  timezone: "Europe/Vilnius",
  defaultLocale: "lt",
  pickupText: "Atsiimkite prie prekystalio",
  settings: { languages: ["lt", "en"], numberFormat: { kind: "range", min: 1, max: 999 } },
});

/** A new owner who signs up a restaurant with one location; nothing approved. */
async function signUp(details: Record<string, unknown> = {}) {
  const email = `owner-${unique()}@example.com`;
  const owner = await signIn(ctx, email);
  const res = await call("POST", "/v1/organizations", {
    cookie: owner.cookie,
    payload: { ...BUSINESS, name: "Kepykla", country: "lt", branch: firstBranch(), ...details },
  });
  expect(res.statusCode, res.body).toBe(201);
  const org = res.json() as { id: string; reviewStatus: string; submittedAt: string | null };
  const [branch] = (await call("GET", "/v1/branches", { cookie: owner.cookie })).json() as [
    { id: string; name: string },
  ];
  return { email, owner, org, branch };
}
const codesOf = async (branchId: string) =>
  (await ctx.db.select().from(schema.qrCodes).where(eq(schema.qrCodes.branchId, branchId))).map(
    (qr) => qr.shortCode,
  );

const decide = (orgId: string, decision: "approved" | "rejected") =>
  decideReview({
    seenAt: undefined,
    db: ctx.db,
    mailer: ctx.mailer,
    webUrl: WEB_URL,
    orgId,
    decision,
  });

const setUpTablet = (cookie: string, branchId: string) =>
  call("POST", "/v1/devices", {
    cookie,
    payload: { branchId, name: "Front counter", mode: "queue" },
  });

describe("signing a restaurant up", () => {
  it("stores the business details and starts pending", async () => {
    const { org, email } = await signUp({ companyNumber: "LT100001234567" });
    expect(org.reviewStatus).toBe("pending");
    expect(org.submittedAt).not.toBeNull();
    const [row] = await ctx.db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.id, org.id));
    expect(row).toMatchObject({
      address: BUSINESS.address,
      websiteUrl: BUSINESS.websiteUrl,
      phone: BUSINESS.phone,
      companyNumber: "LT100001234567",
      reviewStatus: "pending",
      reviewedAt: null,
    });
    expect(ctx.reviewRequests.at(-1)).toMatchObject({
      orgId: org.id,
      name: "Kepykla",
      returning: false,
      ownerEmail: email,
    });
  });

  it("lists its review status on the owner's organizations", async () => {
    const { owner, org } = await signUp();
    const list = (await call("GET", "/v1/organizations", { cookie: owner.cookie })).json();
    expect(list).toEqual([
      expect.objectContaining({ id: org.id, reviewStatus: "pending", reviewedAt: null }),
    ]);
  });

  it.each([
    ["no address", { address: undefined }],
    ["no link", { websiteUrl: undefined }],
    ["an http link", { websiteUrl: "http://kepykla.lt" }],
    ["no phone", { phone: undefined }],
    ["a made-up phone", { phone: "call me" }],
  ])("refuses %s", async (_, details) => {
    const owner = await signIn(ctx, `owner-${unique()}@example.com`);
    const res = await call("POST", "/v1/organizations", {
      cookie: owner.cookie,
      payload: { ...BUSINESS, name: "Kepykla", country: "lt", ...details },
    });
    expect(res.statusCode).toBe(400);
  });

  it("cannot choose its own review status", async () => {
    const owner = await signIn(ctx, `owner-${unique()}@example.com`);
    const res = await call("POST", "/v1/organizations", {
      cookie: owner.cookie,
      payload: { ...BUSINESS, name: "Kepykla", country: "lt", reviewStatus: "approved" },
    });
    // Unknown fields are dropped or refused; either way it never starts approved
    if (res.statusCode === 201) expect(res.json().reviewStatus).toBe("pending");
    else expect(res.statusCode).toBe(400);
  });
});

describe("while pending", () => {
  it("opens nothing: no dashboard, look, location, team or tablet (decision 88)", async () => {
    const { owner, org, branch } = await signUp();
    const at = `/v1/branches/${branch.id}`;
    const closed = [
      ["PATCH", `/v1/organizations/${org.id}`, { look: { foodKind: "pizza" } }],
      ["POST", `/v1/organizations/${org.id}/branches`, firstBranch()],
      ["PATCH", at, { name: "Kaunas" }],
      ["GET", `${at}/setup`],
      ["GET", `${at}/today`],
      ["GET", `${at}/count`],
      ["POST", `${at}/stand-printed`, {}],
      ["GET", `${at}/managers`],
      ["POST", `${at}/invitations`, { email: "ona@example.com" }],
      ["GET", `${at}/team`],
      ["GET", `${at}/staff-pins`],
      ["POST", `${at}/staff-pins`, { displayName: "Ona", pin: "4821" }],
      ["POST", "/v1/devices", { branchId: branch.id, name: "Counter", mode: "queue" }],
      ["GET", `${at}/devices`],
      ["POST", `${at}/tablet-codes`, { name: "Counter", mode: "queue" }],
      ["GET", `${at}/orders`],
      ["POST", `${at}/orders`, { number: "7" }],
      ["GET", `/v1/organizations/${org.id}/logo`],
      ["POST", `/v1/organizations/${org.id}/logo`, { png: null }],
    ] as const;
    const expectClosed = async (when: string) => {
      for (const [method, url, payload] of closed) {
        const res = await call(method, url, { cookie: owner.cookie, payload });
        expect(res.statusCode, `${when}: ${method} ${url} ${res.body}`).toBe(403);
        expect(res.json().code, `${when}: ${method} ${url}`).toBe("restaurant_pending");
      }
    };
    await expectClosed("waiting");
    await decide(org.id, "rejected");
    await expectClosed("refused");
    // Nor is there anything to pay for
    const pay = await call("POST", `/v1/organizations/${org.id}/billing`, {
      cookie: owner.cookie,
      payload: { plan: "pro", term: "month", freeDays: true },
    });
    expect(pay.statusCode, pay.body).toBe(403);
  });

  it("makes the restaurant and its location together, or neither", async () => {
    const { branch } = await signUp();
    expect(branch.name).toBe("Kepykla");
    const [taken] = await ctx.db
      .select({ slug: schema.branches.slug })
      .from(schema.branches)
      .where(eq(schema.branches.id, branch.id));
    const owner = await signIn(ctx, `owner-${unique()}@example.com`);
    const res = await call("POST", "/v1/organizations", {
      cookie: owner.cookie,
      payload: {
        ...BUSINESS,
        name: "Kepykla",
        country: "lt",
        branch: { ...firstBranch(), slug: taken?.slug },
      },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("slug_taken");
    const mine = await call("GET", "/v1/organizations", { cookie: owner.cookie });
    expect(mine.json()).toEqual([]);
  });

  it("the owner sees what they sent and corrects it, until we decide", async () => {
    const { owner, org, branch } = await signUp();
    const mine = async () =>
      (await call("GET", "/v1/organizations", { cookie: owner.cookie })).json()[0];
    const fix = (payload: object, cookie = owner.cookie) =>
      call("POST", `/v1/organizations/${org.id}/fix`, { cookie, payload });
    expect((await mine()).details).toMatchObject(BUSINESS);
    const emails = ctx.reviewRequests.length;
    expect((await fix({})).statusCode).toBe(400);
    const sent = await fix({ name: "Kepyklėlė", address: "Pilies g. 14, Vilnius" });
    expect(sent.statusCode, sent.body).toBe(200);
    expect(await mine()).toMatchObject({
      name: "Kepyklėlė",
      reviewStatus: "pending",
      details: { ...BUSINESS, address: "Pilies g. 14, Vilnius" },
    });
    const place = await call("GET", `/v1/branches/${branch.id}`, { cookie: owner.cookie });
    expect(place.json().name).toBe("Kepyklėlė");
    // We decide from the list, which has it; no email for each typo
    expect(ctx.reviewRequests).toHaveLength(emails);
    const other = await signUp();
    expect((await fix({ name: "Mine now" }, other.owner.cookie)).statusCode).toBe(404);

    await decide(org.id, "approved");
    expect((await fix({ name: "Somewhere else" })).json().code).toBe("already_started");
    expect((await mine()).details).toBeNull();
  });

  it("has no QR code; one from before decision 79 opens no customer page", async () => {
    const { owner, branch } = await signUp();
    expect(await codesOf(branch.id)).toEqual([]);
    const read = await call("GET", `/v1/branches/${branch.id}`, { cookie: owner.cookie });
    expect(read.json().counterCode).toBeNull();
    expect(await codesOf(branch.id)).toEqual([]);
    const code = await ensureCounterCode(ctx.db, branch.id);
    expect((await call("GET", `/v1/public/branches/${code}`)).statusCode).toBe(404);
    const res = await call("POST", `/v1/public/branches/${code}/connect`, {
      payload: { number: "12" },
    });
    expect(res.statusCode).toBe(404);
  });
});

describe("the review", () => {
  it("lists pending restaurants with their owners, oldest first", async () => {
    const first = await signUp();
    const second = await signUp();
    const ids = (await listPending(ctx.db)).map((r) => r.id);
    expect(ids.indexOf(first.org.id)).toBeLessThan(ids.indexOf(second.org.id));
    const entry = (await listPending(ctx.db)).find((r) => r.id === first.org.id);
    expect(entry?.owners).toEqual([first.email]);
  });

  it("approval opens tablets and the customer page, and emails the owner", async () => {
    const { owner, org, branch, email } = await signUp();
    const result = await decide(org.id, "approved");
    const [code] = await codesOf(branch.id);
    expect(code).toMatch(/^[a-z0-9]{8}$/);
    expect(result?.org.reviewStatus).toBe("approved");
    expect(result?.org.reviewedAt).toBeInstanceOf(Date);
    expect(ctx.reviewDecisions.at(-1)).toMatchObject({
      to: email,
      approved: true,
      locale: "lt",
      url: `${new URL(WEB_URL).origin}/owner`,
    });
    expect((await setUpTablet(owner.cookie, branch.id)).statusCode).toBe(201);
    expect((await call("GET", `/v1/public/branches/${code}`)).statusCode).toBe(200);
    expect((await listPending(ctx.db)).map((r) => r.id)).not.toContain(org.id);
  });

  it("rejection keeps everything closed, even a tablet set up before", async () => {
    const { owner, org, branch, email } = await signUp();
    await decide(org.id, "approved");
    const tablet = (await setUpTablet(owner.cookie, branch.id)).json() as { key: string };
    await decide(org.id, "rejected");
    expect(ctx.reviewDecisions.at(-1)).toMatchObject({ to: email, approved: false });
    expect((await setUpTablet(owner.cookie, branch.id)).statusCode).toBe(403);
    const order = await call("POST", `/v1/branches/${branch.id}/orders`, {
      headers: { authorization: `Device ${tablet.key}` },
      payload: { number: "12" },
    });
    // The tablet was revoked with the rejection, so its key no longer works at all
    expect(order.statusCode).toBe(401);
    const device = await call("GET", "/v1/device", {
      headers: { authorization: `Device ${tablet.key}` },
    });
    expect(device.statusCode).toBe(401);
  });

  it("a staff member signed in with their own account can't act once it is rejected", async () => {
    const { owner, org, branch } = await signUp();
    await decide(org.id, "approved");
    const opened = await call("POST", `/v1/branches/${branch.id}/orders`, {
      cookie: owner.cookie,
      payload: { number: "12" },
    });
    expect(opened.statusCode, opened.body).toBe(201);
    const orderId = (opened.json() as { id: string }).id;
    await decide(org.id, "rejected");
    for (const [method, url] of [
      ["POST", `/v1/orders/${orderId}/ready`],
      ["POST", `/v1/orders/${orderId}/recall`],
      ["POST", `/v1/branches/${branch.id}/orders`],
      ["GET", `/v1/branches/${branch.id}/orders`],
    ] as const) {
      const res = await call(method, url, {
        cookie: owner.cookie,
        ...(method === "POST" ? { payload: url.endsWith("/orders") ? { number: "13" } : {} } : {}),
      });
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      expect(res.json().code).toBe("restaurant_pending");
    }
  });

  it("knows no unknown organization", async () => {
    expect(await decide("00000000-0000-4000-8000-000000000000", "approved")).toBeNull();
  });

  it("emails in the restaurant's language, English outside LT and FR", () => {
    expect(reviewLocale("LT")).toBe("lt");
    expect(reviewLocale("FR")).toBe("fr");
    expect(reviewLocale("DE")).toBe("en");
  });
});
