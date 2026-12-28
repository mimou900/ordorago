// "Before your first customer" on /owner (decision 88): each step's progress comes from real data.
import { applyOrderTransition, eq, schema } from "@ordorago/db";
import { commitReady, requestReady } from "@ordorago/shared/orders";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decideReview } from "../src/review.ts";
import {
  addBranch,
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
  const branch = { id: await addBranch(ctx, org.id) };
  const setup = async () => {
    const res = await call("GET", `/v1/branches/${branch.id}/setup`, { cookie: owner.cookie });
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };
  const post = (url: string, payload: object, key?: string) =>
    call("POST", url, {
      payload,
      ...(key ? { headers: { authorization: `Device ${key}` } } : { cookie: owner.cookie }),
    });
  const connect = async () => {
    const made = await post("/v1/devices", {
      branchId: branch.id,
      name: "Front counter",
      mode: "queue",
    });
    const { device, key } = made.json() as { device: { id: string }; key: string };
    return { key, revoke: () => post(`/v1/devices/${device.id}/revoke`, {}) };
  };
  const tryOrder = async (key: string) => {
    const { id } = (await post(`/v1/branches/${branch.id}/orders`, { number: "7" }, key)).json();
    const ready = async () => {
      const now = new Date();
      await applyOrderTransition(ctx.db, id, (s) => requestReady(s, now, { kind: "system" }));
      await applyOrderTransition(ctx.db, id, (s) =>
        commitReady(s, new Date(now.getTime() + 4000), { kind: "system" }),
      );
    };
    return { ready };
  };
  const takeCode = async () => (await post(`/v1/branches/${branch.id}/stand-printed`, {})).json();
  return { owner, org, branch, setup, connect, tryOrder, takeCode };
}

const approve = (orgId: string) =>
  decideReview({
    seenAt: undefined,
    db: ctx.db,
    mailer: ctx.mailer,
    webUrl: WEB_URL,
    orgId,
    decision: "approved",
  });

describe("the setup guide", () => {
  it("opens once approved, with nothing done", async () => {
    const { owner, org, branch, setup } = await restaurant();
    const early = await call("GET", `/v1/branches/${branch.id}/setup`, { cookie: owner.cookie });
    expect(early.json().code).toBe("restaurant_pending");
    await approve(org.id);
    expect(await setup()).toEqual({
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
    const { org, setup, connect, tryOrder } = await restaurant();
    await approve(org.id);
    const tablet = await connect();
    expect((await setup()).tablets).toBe(1);
    const order = await tryOrder(tablet.key);
    // Still waiting: not done yet
    expect((await setup()).testOrderReady).toBe(false);
    await order.ready();
    expect((await setup()).testOrderReady).toBe(true);
    await tablet.revoke();
    expect((await setup()).tablets).toBe(0);
  });

  it("is live by itself once all three are done, since the last of them, for good", async () => {
    const { org, branch, setup, connect, tryOrder, takeCode } = await restaurant();
    await approve(org.id);
    const tablet = await connect();
    await (await tryOrder(tablet.key)).ready();
    expect((await setup()).liveAt).toBeNull();
    const taken = await takeCode();
    const { liveAt } = await setup();
    const [ready] = await ctx.db
      .select({ at: schema.orders.readyAt })
      .from(schema.orders)
      .where(eq(schema.orders.branchId, branch.id));
    const last = Math.max(Date.parse(taken.standPrintedAt), Number(ready?.at));
    expect(Date.parse(liveAt)).toBe(last);
    // The tablet breaks one day: they stay live, and the list does not come back
    await tablet.revoke();
    expect((await setup()).liveAt).toBe(liveAt);
  });

  it("is only for the restaurant's owners and managers", async () => {
    const { org, branch } = await restaurant();
    const outsider = await signIn(ctx, `outsider-${unique()}@example.com`);
    for (const [method, url] of [
      ["GET", `/v1/branches/${branch.id}/setup`],
      ["POST", `/v1/branches/${branch.id}/stand-printed`],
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
