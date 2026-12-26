// The setup guide on /owner (decision 50): each step's progress comes from real data.
import { applyOrderTransition, eq, schema } from "@ordorago/db";
import { commitReady, requestReady } from "@ordorago/shared/orders";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decideReview } from "../src/review.ts";
import { BUSINESS, WEB_URL, buildTestApp, freshIp, signIn, type TestContext } from "./helpers.ts";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await buildTestApp();
});
afterAll(async () => {
  await ctx.close();
});

let n = 0;
const unique = () => `${Date.now().toString(36)}g${(n += 1)}`;

function call(
  method: "GET" | "POST",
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

async function restaurant() {
  const owner = await signIn(ctx, `owner-${unique()}@example.com`);
  const org = (
    await call("POST", "/v1/organizations", {
      cookie: owner.cookie,
      payload: { ...BUSINESS, name: "Kepykla", country: "lt" },
    })
  ).json() as { id: string };
  const branch = (
    await call("POST", `/v1/organizations/${org.id}/branches`, {
      cookie: owner.cookie,
      payload: {
        name: "Vilnius",
        slug: `vilnius-${unique()}`,
        timezone: "Europe/Vilnius",
        defaultLocale: "lt",
        pickupText: "Atsiimkite prie prekystalio",
        settings: { languages: ["lt", "en"], numberFormat: { kind: "range", min: 1, max: 999 } },
      },
    })
  ).json() as { id: string };
  const setup = async () => {
    const res = await call("GET", `/v1/branches/${branch.id}/setup`, { cookie: owner.cookie });
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };
  return { owner, org, branch, setup };
}

const approve = (orgId: string) =>
  decideReview({ db: ctx.db, mailer: ctx.mailer, webUrl: WEB_URL, orgId, decision: "approved" });

describe("the setup guide", () => {
  it("starts with nothing done but the business and the location", async () => {
    const { setup } = await restaurant();
    expect(await setup()).toEqual({
      reviewStatus: "pending",
      standPrintedAt: null,
      tablets: 0,
      testOrderReady: false,
      liveAt: null,
    });
  });

  it("records the QR code taken once, and only once approved", async () => {
    const { owner, org, branch, setup } = await restaurant();
    const early = await call("POST", `/v1/branches/${branch.id}/stand-printed`, {
      cookie: owner.cookie,
      payload: {},
    });
    expect(early.json().code).toBe("restaurant_pending");
    await approve(org.id);
    const first = await call("POST", `/v1/branches/${branch.id}/stand-printed`, {
      cookie: owner.cookie,
      payload: {},
    });
    expect(first.statusCode).toBe(200);
    const at = first.json().standPrintedAt as string;
    expect(at).not.toBeNull();
    const again = await call("POST", `/v1/branches/${branch.id}/stand-printed`, {
      cookie: owner.cookie,
      payload: {},
    });
    expect(again.json().standPrintedAt).toBe(at);
    expect((await setup()).standPrintedAt).toBe(at);
  });

  it("counts tablets that are not revoked, and a test order once it reached READY", async () => {
    const { owner, org, branch, setup } = await restaurant();
    await approve(org.id);
    const tablet = (
      await call("POST", "/v1/devices", {
        cookie: owner.cookie,
        payload: { branchId: branch.id, name: "Front counter", mode: "queue" },
      })
    ).json() as { device: { id: string }; key: string };
    expect((await setup()).tablets).toBe(1);

    const order = (
      await call("POST", `/v1/branches/${branch.id}/orders`, {
        headers: { authorization: `Device ${tablet.key}` },
        payload: { number: "7" },
      })
    ).json() as { id: string };
    // Still waiting: not done yet
    expect((await setup()).testOrderReady).toBe(false);
    const now = new Date();
    await applyOrderTransition(ctx.db, order.id, (s) => requestReady(s, now, { kind: "system" }));
    await applyOrderTransition(ctx.db, order.id, (s) =>
      commitReady(s, new Date(now.getTime() + 4000), { kind: "system" }),
    );
    expect((await setup()).testOrderReady).toBe(true);

    await call("POST", `/v1/devices/${tablet.device.id}/revoke`, {
      cookie: owner.cookie,
      payload: {},
    });
    expect((await setup()).tablets).toBe(0);
  });

  it("goes live only once approved", async () => {
    const { owner, org, branch, setup } = await restaurant();
    const early = await call("POST", `/v1/branches/${branch.id}/live`, {
      cookie: owner.cookie,
      payload: {},
    });
    expect(early.statusCode).toBe(403);
    expect(early.json().code).toBe("restaurant_pending");
    await approve(org.id);
    const live = await call("POST", `/v1/branches/${branch.id}/live`, {
      cookie: owner.cookie,
      payload: {},
    });
    expect(live.statusCode).toBe(200);
    expect((await setup()).liveAt).toBe(live.json().liveAt);
    const [row] = await ctx.db
      .select()
      .from(schema.branches)
      .where(eq(schema.branches.id, branch.id));
    expect(row?.liveAt).toBeInstanceOf(Date);
  });

  it("is only for the restaurant's owners and managers", async () => {
    const { org, branch } = await restaurant();
    const outsider = await signIn(ctx, `outsider-${unique()}@example.com`);
    for (const [method, url] of [
      ["GET", `/v1/branches/${branch.id}/setup`],
      ["POST", `/v1/branches/${branch.id}/stand-printed`],
      ["POST", `/v1/branches/${branch.id}/live`],
    ] as const) {
      const res = await call(method, url, {
        cookie: outsider.cookie,
        ...(method === "POST" ? { payload: {} } : {}),
      });
      expect(res.statusCode, `${method} ${url}`).toBe(404);
    }
    const staff = await signIn(ctx, `staff-${unique()}@example.com`);
    await ctx.db
      .insert(schema.memberships)
      .values({ userId: staff.userId, orgId: org.id, role: "staff", branchIds: [branch.id] });
    const routes = [
      ["GET", `/v1/branches/${branch.id}/setup`],
      ["POST", `/v1/branches/${branch.id}/stand-printed`],
      ["POST", `/v1/branches/${branch.id}/live`],
    ] as const;
    for (const [method, url] of routes) {
      const res = await call(method, url, {
        cookie: staff.cookie,
        ...(method === "POST" ? { payload: {} } : {}),
      });
      expect(res.statusCode, `staff ${method} ${url}`).toBe(403);
    }
    // A manager of another location of the same restaurant can't see this one
    const manager = await signIn(ctx, `manager-${unique()}@example.com`);
    await ctx.db.insert(schema.memberships).values({
      userId: manager.userId,
      orgId: org.id,
      role: "manager",
      branchIds: ["00000000-0000-4000-8000-000000000000"],
    });
    for (const [method, url] of routes) {
      const res = await call(method, url, {
        cookie: manager.cookie,
        ...(method === "POST" ? { payload: {} } : {}),
      });
      expect(res.statusCode, `other manager ${method} ${url}`).toBe(404);
    }
    expect((await call("GET", `/v1/branches/${branch.id}/setup`)).statusCode).toBe(401);
  });
});
