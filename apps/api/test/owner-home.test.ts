// The owner's home (decision 62): what the restaurant cooks, and today's orders.
import { eq, insertOrder, schema } from "@ordorago/db";
import { serviceDateFor } from "@ordorago/shared/service-date";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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

let n = 0;
const unique = () => `${Date.now().toString(36)}h${(n += 1)}`;
const call = (method: "GET" | "POST" | "PATCH", url: string, cookie?: string, payload?: object) =>
  ctx.app.inject({
    method,
    url,
    remoteAddress: freshIp(),
    headers: { origin: WEB_URL, ...(cookie ? { cookie } : {}) },
    ...(payload ? { payload } : {}),
  });

async function restaurant(look?: object) {
  const { cookie } = await signIn(ctx, `owner-${unique()}@example.com`);
  const res = await call("POST", "/v1/organizations", cookie, {
    ...BUSINESS,
    name: "Kebabinė",
    country: "lt",
    ...(look ? { look } : {}),
  });
  expect(res.statusCode, res.body).toBe(201);
  const org = res.json() as { id: string; look: unknown };
  await approveOrg(ctx, org.id);
  const branch = (
    await call("POST", `/v1/organizations/${org.id}/branches`, cookie, {
      name: "Vilnius",
      slug: `vilnius-${unique()}`,
      timezone: "Europe/Vilnius",
      defaultLocale: "lt",
      pickupText: "Prie prekystalio",
      settings: { languages: ["lt", "en"], numberFormat: { kind: "range", min: 1, max: 999 } },
    })
  ).json() as { id: string };
  return { cookie, org, branch };
}

/** Someone else in the same organization. */
async function colleague(orgId: string, role: "manager" | "staff", branchIds: string[]) {
  const email = `${role}-${unique()}@example.com`;
  const { cookie } = await signIn(ctx, email);
  const [user] = await ctx.db.select().from(schema.user).where(eq(schema.user.email, email));
  await ctx.db
    .insert(schema.memberships)
    .values({ userId: (user as { id: string }).id, orgId, role, branchIds });
  return cookie;
}

describe("what the restaurant cooks", () => {
  it("is chosen at sign-up, or later by the owner", async () => {
    const { cookie, org } = await restaurant({ foodKind: "kebab" });
    expect(org.look).toEqual({ foodKind: "kebab", also: [], dish: null, tint: null });
    const look = { foodKind: "other", also: ["pizza", "burger"], dish: "Falafel", tint: "noodles" };
    const res = await call("PATCH", `/v1/organizations/${org.id}`, cookie, { look });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ look, name: "Kebabinė", role: "owner" });
    const [listed] = (await call("GET", "/v1/organizations", cookie)).json() as [object];
    expect(listed).toMatchObject({ look });
    // Back to a kind of ours: the dish and the colour go
    const pizza = await call("PATCH", `/v1/organizations/${org.id}`, cookie, {
      look: { foodKind: "pizza" },
    });
    expect(pizza.json().look).toEqual({ foodKind: "pizza", also: [], dish: null, tint: null });
  });

  it("is null until chosen, and an unknown kind is refused", async () => {
    const { cookie, org } = await restaurant();
    expect(org.look).toBeNull();
    const res = await call("PATCH", `/v1/organizations/${org.id}`, cookie, {
      look: { foodKind: "soup" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("changes nothing else, whatever is sent along", async () => {
    const { cookie, org } = await restaurant();
    await call("PATCH", `/v1/organizations/${org.id}`, cookie, {
      look: { foodKind: "cafe", plan: "own" },
      reviewStatus: "rejected",
      plan: "own",
    });
    const [row] = await ctx.db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.id, org.id));
    expect(row).toMatchObject({ foodKind: "cafe", reviewStatus: "approved", plan: "new" });
  });

  it("belongs to the owner: not to a manager, a stranger or a visitor", async () => {
    const { org, branch } = await restaurant();
    const url = `/v1/organizations/${org.id}`;
    const body = { look: { foodKind: "sushi" } };
    const manager = await colleague(org.id, "manager", [branch.id]);
    expect((await call("PATCH", url, manager, body)).statusCode).toBe(403);
    const { cookie: stranger } = await signIn(ctx, `other-${unique()}@example.com`);
    expect((await call("PATCH", url, stranger, body)).statusCode).toBe(404);
    expect((await call("PATCH", url, undefined, body)).statusCode).toBe(401);
  });
});

describe("today's orders", () => {
  it("shows the newest open ones and counts the day by the location's own hours", async () => {
    const { cookie, branch } = await restaurant();
    const url = `/v1/branches/${branch.id}/today`;
    expect((await call("GET", url, cookie)).json()).toEqual({
      waiting: [],
      ready: [],
      open: { waiting: 0, ready: 0 },
      orders: 0,
      hours: [],
    });

    const serviceDate = serviceDateFor("Europe/Vilnius", new Date());
    const hourUtc = (h: number, m: number) => new Date(Date.UTC(2026, 11, 24, h, m)); // Vilnius is two hours ahead in winter
    const add = async (number: string, createdAt: Date, values: object = {}) => {
      const { order } = await insertOrder(ctx.db, {
        branchId: branch.id,
        number,
        serviceDate,
        source: "staff",
        actor: { kind: "system" },
        now: new Date(),
      });
      await ctx.db
        .update(schema.orders)
        .set({ createdAt, ...values })
        .where(eq(schema.orders.id, order.id));
    };
    await add("001", hourUtc(9, 5), { status: "COLLECTED", closedAt: new Date() });
    for (const [i, number] of ["002", "003", "004", "005"].entries()) {
      await add(number, hourUtc(10, i));
    }
    await add("006", hourUtc(10, 30), { status: "READY", readyAt: new Date() });
    await add("007", hourUtc(10, 40), { serviceDate: "2020-01-01" });

    expect((await call("GET", url, cookie)).json()).toEqual({
      waiting: ["005", "004", "003"],
      ready: ["006"],
      open: { waiting: 4, ready: 1 },
      orders: 6,
      hours: [
        { hour: 11, orders: 1 },
        { hour: 12, orders: 5 },
      ],
    });
  });

  it("is for the owner and the location's manager only", async () => {
    const { org, branch } = await restaurant();
    const url = `/v1/branches/${branch.id}/today`;
    expect(
      (await call("GET", url, await colleague(org.id, "manager", [branch.id]))).statusCode,
    ).toBe(200);
    expect((await call("GET", url, await colleague(org.id, "staff", [branch.id]))).statusCode).toBe(
      403,
    );
    expect((await call("GET", url, await colleague(org.id, "manager", []))).statusCode).toBe(404);
    expect((await call("GET", url)).statusCode).toBe(401);
  });
});
