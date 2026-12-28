import { eq, schema } from "@ordorago/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ORGANIZATIONS_PER_ACCOUNT } from "../src/routes/organizations.ts";
import {
  approveOrg,
  BUSINESS,
  WEB_URL,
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

function call(method: "GET" | "POST" | "PATCH", url: string, cookie?: string, payload?: unknown) {
  return ctx.app.inject({
    method,
    url,
    remoteAddress: freshIp(),
    headers: { origin: WEB_URL, ...(cookie ? { cookie } : {}) },
    ...(payload === undefined ? {} : { payload: payload as object }),
  });
}

const branchBody = (overrides: Record<string, unknown> = {}) => ({
  name: "Vilnius Old Town",
  slug: `vilnius-${unique()}`,
  timezone: "Europe/Vilnius",
  defaultLocale: "lt",
  pickupText: "Atsiimkite prie prekystalio",
  settings: { languages: ["lt", "en"] },
  ...overrides,
});

/** An owner with an organization and two branches, plus a manager and a staff member on branch A. */
async function setup() {
  const owner = await signIn(ctx, `owner-${unique()}@example.com`);
  const org = (
    await call("POST", "/v1/organizations", owner.cookie, {
      ...BUSINESS,
      name: "Kepykla",
      country: "lt",
    })
  ).json();
  await approveOrg(ctx, org.id);
  const branchA = (
    await call("POST", `/v1/organizations/${org.id}/branches`, owner.cookie, branchBody())
  ).json();
  const branchB = (
    await call("POST", `/v1/organizations/${org.id}/branches`, owner.cookie, branchBody())
  ).json();

  const manager = await signIn(ctx, `manager-${unique()}@example.com`);
  const staff = await signIn(ctx, `staff-${unique()}@example.com`);
  const outsider = await signIn(ctx, `outsider-${unique()}@example.com`);
  await ctx.db.insert(schema.memberships).values([
    { userId: manager.userId, orgId: org.id, role: "manager", branchIds: [branchA.id] },
    { userId: staff.userId, orgId: org.id, role: "staff", branchIds: [branchA.id] },
  ]);
  return { owner, manager, staff, outsider, org, branchA, branchB };
}

describe("authentication", () => {
  it.each([
    ["GET", "/v1/organizations"],
    ["POST", "/v1/organizations"],
    ["GET", "/v1/branches"],
    ["GET", "/v1/branches/00000000-0000-4000-8000-000000000000"],
  ] as const)("%s %s needs a session", async (method, url) => {
    const res = await call(method, url, undefined, method === "POST" ? {} : undefined);
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ code: "unauthorized", message: expect.any(String) });
  });

  it("rejects a forged session cookie", async () => {
    const res = await call("GET", "/v1/organizations", "better-auth.session_token=forged.value");
    expect(res.statusCode).toBe(401);
  });
});

describe("organizations", () => {
  it("creating one makes the caller its owner", async () => {
    const owner = await signIn(ctx, `owner-${unique()}@example.com`);
    const res = await call("POST", "/v1/organizations", owner.cookie, {
      ...BUSINESS,
      name: " Kepykla ",
      country: "lt",
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ name: "Kepykla", country: "LT", role: "owner" });
    const list = (await call("GET", "/v1/organizations", owner.cookie)).json();
    expect(list).toEqual([expect.objectContaining({ id: res.json().id, role: "owner" })]);
  });

  it("lists only the caller's organizations", async () => {
    const { outsider, org } = await setup();
    const list = (await call("GET", "/v1/organizations", outsider.cookie)).json() as {
      id: string;
    }[];
    expect(list.map((o) => o.id)).not.toContain(org.id);
  });

  it(`one account owns at most ${ORGANIZATIONS_PER_ACCOUNT}`, async () => {
    const owner = await signIn(ctx, `owner-${unique()}@example.com`);
    const create = () =>
      call("POST", "/v1/organizations", owner.cookie, {
        ...BUSINESS,
        name: "Kepykla",
        country: "lt",
      });
    for (let i = 0; i < ORGANIZATIONS_PER_ACCOUNT; i += 1) {
      expect((await create()).statusCode).toBe(201);
    }
    const over = await create();
    expect(over.statusCode).toBe(403);
    expect(over.json()).toMatchObject({ code: "organizations_limit" });
    const list = (await call("GET", "/v1/organizations", owner.cookie)).json() as unknown[];
    expect(list).toHaveLength(ORGANIZATIONS_PER_ACCOUNT);
  });

  it("requests sent at the same moment can't go past the limit", async () => {
    const owner = await signIn(ctx, `owner-${unique()}@example.com`);
    const results = await Promise.all(
      Array.from({ length: ORGANIZATIONS_PER_ACCOUNT + 3 }, () =>
        call("POST", "/v1/organizations", owner.cookie, {
          ...BUSINESS,
          name: "Kepykla",
          country: "lt",
        }),
      ),
    );
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes.filter((c) => c === 201)).toHaveLength(ORGANIZATIONS_PER_ACCOUNT);
    expect(codes.filter((c) => c === 403)).toHaveLength(3);
  });

  it("being a manager or staff elsewhere doesn't count", async () => {
    const { manager, staff } = await setup();
    for (const person of [manager, staff]) {
      for (let i = 0; i < ORGANIZATIONS_PER_ACCOUNT; i += 1) {
        const res = await call("POST", "/v1/organizations", person.cookie, {
          ...BUSINESS,
          name: "Kepykla",
          country: "lt",
        });
        expect(res.statusCode).toBe(201);
      }
    }
  });

  it("validates the body", async () => {
    const owner = await signIn(ctx, `owner-${unique()}@example.com`);
    const res = await call("POST", "/v1/organizations", owner.cookie, {
      name: "",
      country: "Lithuania",
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: "invalid_request" });
  });
});

describe("creating branches", () => {
  it("the owner creates a branch with the Blueprint's default settings", async () => {
    const { branchA } = await setup();
    expect(branchA).toMatchObject({
      defaultLocale: "lt",
      settings: {
        reminderDelaySeconds: 120,
        maxReminders: 2,
        autoCloseHours: 4,
        numberFormat: { kind: "range", min: 1, max: 999 },
        languages: ["lt", "en"],
      },
    });
  });

  it("a taken slug answers 409", async () => {
    const { owner, org, branchA } = await setup();
    const res = await call(
      "POST",
      `/v1/organizations/${org.id}/branches`,
      owner.cookie,
      branchBody({ slug: branchA.slug }),
    );
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: "slug_taken" });
  });

  it("the default language must be one the branch offers", async () => {
    const { owner, org } = await setup();
    const res = await call(
      "POST",
      `/v1/organizations/${org.id}/branches`,
      owner.cookie,
      branchBody({ defaultLocale: "fr" }),
    );
    expect(res.statusCode).toBe(400);
  });

  it.each(["manager", "staff"] as const)("a %s cannot create branches (403)", async (role) => {
    const s = await setup();
    const res = await call(
      "POST",
      `/v1/organizations/${s.org.id}/branches`,
      s[role].cookie,
      branchBody(),
    );
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: "forbidden" });
  });

  it("someone outside the organization gets 404, not a hint that it exists", async () => {
    const { outsider, org } = await setup();
    const res = await call(
      "POST",
      `/v1/organizations/${org.id}/branches`,
      outsider.cookie,
      branchBody(),
    );
    expect(res.statusCode).toBe(404);
  });

  it("an invalid id answers 400, not a server error", async () => {
    const owner = await signIn(ctx, `owner-${unique()}@example.com`);
    const res = await call(
      "POST",
      "/v1/organizations/not-a-uuid/branches",
      owner.cookie,
      branchBody(),
    );
    expect(res.statusCode).toBe(400);
  });
});

describe("seeing branches", () => {
  it("owners see every branch; managers and staff only theirs; outsiders none", async () => {
    const s = await setup();
    const ids = async (cookie: string) =>
      ((await call("GET", "/v1/branches", cookie)).json() as { id: string }[])
        .map((b) => b.id)
        .sort();
    expect(await ids(s.owner.cookie)).toEqual([s.branchA.id, s.branchB.id].sort());
    expect(await ids(s.manager.cookie)).toEqual([s.branchA.id]);
    expect(await ids(s.staff.cookie)).toEqual([s.branchA.id]);
    expect(await ids(s.outsider.cookie)).toEqual([]);
  });

  it("a branch the caller may not see answers 404", async () => {
    const s = await setup();
    expect((await call("GET", `/v1/branches/${s.branchB.id}`, s.manager.cookie)).statusCode).toBe(
      404,
    );
    expect((await call("GET", `/v1/branches/${s.branchA.id}`, s.outsider.cookie)).statusCode).toBe(
      404,
    );
    expect((await call("GET", `/v1/branches/${s.branchA.id}`, s.staff.cookie)).statusCode).toBe(
      200,
    );
  });

  it("one branch comes with its stand's counter code once approved, the same every time", async () => {
    const s = await setup();
    await ctx.db
      .update(schema.organizations)
      .set({ reviewStatus: "pending" })
      .where(eq(schema.organizations.id, s.org.id));
    const early = (await call("GET", `/v1/branches/${s.branchA.id}`, s.owner.cookie)).json();
    expect(early.counterCode).toBeNull();
    await approveOrg(ctx, s.org.id);
    const first = (await call("GET", `/v1/branches/${s.branchA.id}`, s.owner.cookie)).json();
    expect(first.counterCode).toMatch(/^[a-z0-9]{8}$/);
    const again = (await call("GET", `/v1/branches/${s.branchA.id}`, s.manager.cookie)).json();
    expect(again.counterCode).toBe(first.counterCode);
  });

  it("one branch comes with its customers' ratings of the last 30 days: average and count only", async () => {
    const s = await setup();
    const none = (await call("GET", `/v1/branches/${s.branchA.id}`, s.owner.cookie)).json();
    expect(none.ratings).toEqual({ days: 30, count: 0, average: null });
    const day = 24 * 60 * 60 * 1000;
    const rows = [
      { rating: 5, ratedAt: new Date() },
      { rating: 4, ratedAt: new Date(Date.now() - 2 * day) },
      { rating: 4, ratedAt: new Date(Date.now() - 3 * day) },
      { rating: 1, ratedAt: new Date(Date.now() - 31 * day) }, // too old
      { rating: null, ratedAt: null }, // not rated
    ];
    await ctx.db.insert(schema.orders).values(
      rows.map((r, i) => ({
        branchId: s.branchA.id,
        number: String(500 + i),
        serviceDate: "2026-12-01",
        source: "customer" as const,
        status: "COLLECTED" as const,
        publicToken: `rate${unique()}${i}`.padEnd(22, "x"),
        ...r,
      })),
    );
    const res = (await call("GET", `/v1/branches/${s.branchA.id}`, s.owner.cookie)).json();
    expect(res.ratings).toEqual({ days: 30, count: 3, average: 4.3 });
  });
});

describe("updating branches", () => {
  it("a partial update keeps every other setting", async () => {
    const s = await setup();
    const res = await call("PATCH", `/v1/branches/${s.branchA.id}`, s.owner.cookie, {
      pickupText: "Prie baro",
      settings: { maxReminders: 1 },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      pickupText: "Prie baro",
      settings: { maxReminders: 1, reminderDelaySeconds: 120, languages: ["lt", "en"] },
    });
  });

  it("a manager can update their own branch but not another", async () => {
    const s = await setup();
    expect(
      (await call("PATCH", `/v1/branches/${s.branchA.id}`, s.manager.cookie, { name: "A" }))
        .statusCode,
    ).toBe(200);
    expect(
      (await call("PATCH", `/v1/branches/${s.branchB.id}`, s.manager.cookie, { name: "B" }))
        .statusCode,
    ).toBe(404);
  });

  it("staff can see their branch but not change it (403)", async () => {
    const s = await setup();
    const res = await call("PATCH", `/v1/branches/${s.branchA.id}`, s.staff.cookie, {
      name: "Mine now",
    });
    expect(res.statusCode).toBe(403);
  });

  it("an outsider gets 404", async () => {
    const s = await setup();
    expect(
      (await call("PATCH", `/v1/branches/${s.branchA.id}`, s.outsider.cookie, { name: "X" }))
        .statusCode,
    ).toBe(404);
  });

  it("removing the default language from the offered languages is refused", async () => {
    const s = await setup();
    const res = await call("PATCH", `/v1/branches/${s.branchA.id}`, s.owner.cookie, {
      settings: { languages: ["en"] },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: "default_locale_not_offered" });
  });

  it("changing the slug to a taken one answers 409", async () => {
    const s = await setup();
    const res = await call("PATCH", `/v1/branches/${s.branchA.id}`, s.owner.cookie, {
      slug: s.branchB.slug,
    });
    expect(res.statusCode).toBe(409);
  });

  it("review and social links: saved checked and tidied, cleared with null or an empty string", async () => {
    const s = await setup();
    const res = await call("PATCH", `/v1/branches/${s.branchA.id}`, s.owner.cookie, {
      links: {
        review: "https://g.page/r/CU1abc/review",
        instagram: "instagram.com/kepykla",
        website: "https://kepykla.lt",
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().links).toEqual({
      review: "https://g.page/r/CU1abc/review",
      instagram: "https://instagram.com/kepykla",
      facebook: null,
      tiktok: null,
      website: "https://kepykla.lt/",
    });
    // Only what is sent changes
    const cleared = await call("PATCH", `/v1/branches/${s.branchA.id}`, s.owner.cookie, {
      links: { instagram: "", website: null },
    });
    expect(cleared.json().links).toEqual({
      review: "https://g.page/r/CU1abc/review",
      instagram: null,
      facebook: null,
      tiktok: null,
      website: null,
    });
  });

  it.each([
    ["http, not https", { website: "http://kepykla.lt" }],
    ["a script", { website: "javascript:alert(1)" }],
    ["a social link on another site", { facebook: "https://evil.example/kepykla" }],
    ["a review link that is not Google's", { review: "https://tripadvisor.com/kepykla" }],
    ["a local address", { website: "https://127.0.0.1/" }],
    ["a link that is far too long", { website: `https://kepykla.lt/${"a".repeat(1200)}` }],
  ])("refuses %s, and stores nothing", async (_name, links) => {
    const s = await setup();
    const res = await call("PATCH", `/v1/branches/${s.branchA.id}`, s.owner.cookie, { links });
    expect(res.statusCode).toBe(400);
    const after = (await call("GET", `/v1/branches/${s.branchA.id}`, s.owner.cookie)).json();
    expect(Object.values(after.links).every((v) => v === null)).toBe(true);
  });

  it("staff can't change the links", async () => {
    const s = await setup();
    const res = await call("PATCH", `/v1/branches/${s.branchA.id}`, s.staff.cookie, {
      links: { website: "https://kepykla.lt" },
    });
    expect(res.statusCode).toBe(403);
  });

  it("ignores fields that are not part of a branch update", async () => {
    const s = await setup();
    const res = await call("PATCH", `/v1/branches/${s.branchA.id}`, s.owner.cookie, {
      orgId: "00000000-0000-4000-8000-000000000000",
      id: "00000000-0000-4000-8000-000000000001",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: s.branchA.id, orgId: s.org.id });
  });
});

describe("plumbing", () => {
  it("GET /health answers ok", async () => {
    const res = await call("GET", "/health");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
  });

  it("unknown routes answer 404 in the standard error format", async () => {
    const res = await call("GET", "/v1/nothing-here");
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ code: "not_found", message: expect.any(String) });
  });

  it("CORS allows the web app's origin with credentials, and no other origin", async () => {
    const ok = await ctx.app.inject({
      method: "OPTIONS",
      url: "/v1/organizations",
      headers: { origin: WEB_URL, "access-control-request-method": "POST" },
    });
    expect(ok.headers["access-control-allow-origin"]).toBe(WEB_URL);
    expect(ok.headers["access-control-allow-credentials"]).toBe("true");
    const evil = await ctx.app.inject({
      method: "OPTIONS",
      url: "/v1/organizations",
      headers: { origin: "https://evil.example", "access-control-request-method": "POST" },
    });
    expect(evil.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
