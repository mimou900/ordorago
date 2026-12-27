// Staff order endpoints (Blueprint §7): every role, every branch boundary, and the 3-second
// READY window over HTTP, including a real worker committing it.
import { applyOrderTransition, eq, schema } from "@ordorago/db";
import { commitReady, READY_UNDO_WINDOW_MS } from "@ordorago/shared/orders";
import { createOrdersWorker } from "@ordorago/worker/jobs";
import { silentLogger } from "@ordorago/worker/log";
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

function call(method: "GET" | "POST", url: string, cookie?: string, payload?: unknown) {
  return ctx.app.inject({
    method,
    url,
    remoteAddress: freshIp(),
    headers: { origin: WEB_URL, ...(cookie ? { cookie } : {}) },
    ...(payload === undefined ? {} : { payload: payload as object }),
  });
}

/** An owner with two branches; a manager and a staff member on A; staff on B; an outsider. */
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
  const branchBody = () => ({
    name: "Vilnius",
    slug: `vilnius-${unique()}`,
    timezone: "Europe/Vilnius",
    defaultLocale: "lt",
    pickupText: "Atsiimkite prie prekystalio",
    settings: { languages: ["lt", "en"], numberFormat: { kind: "range", min: 1, max: 999 } },
  });
  const branchA = (
    await call("POST", `/v1/organizations/${org.id}/branches`, owner.cookie, branchBody())
  ).json();
  const branchB = (
    await call("POST", `/v1/organizations/${org.id}/branches`, owner.cookie, branchBody())
  ).json();
  const manager = await signIn(ctx, `manager-${unique()}@example.com`);
  const staff = await signIn(ctx, `staff-${unique()}@example.com`);
  const staffB = await signIn(ctx, `staffb-${unique()}@example.com`);
  const outsider = await signIn(ctx, `outsider-${unique()}@example.com`);
  await ctx.db.insert(schema.memberships).values([
    { userId: manager.userId, orgId: org.id, role: "manager", branchIds: [branchA.id] },
    { userId: staff.userId, orgId: org.id, role: "staff", branchIds: [branchA.id] },
    { userId: staffB.userId, orgId: org.id, role: "staff", branchIds: [branchB.id] },
  ]);
  return { owner, manager, staff, staffB, outsider, branchA, branchB };
}

let s: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => {
  s = await setup();
});

let nextNumber = 100;
/** Creates an order on branch A as staff, returns its JSON. */
async function createOrder(options: { ready?: boolean; branchId?: string; cookie?: string } = {}) {
  nextNumber += 1;
  const res = await call(
    "POST",
    `/v1/branches/${options.branchId ?? s.branchA.id}/orders`,
    options.cookie ?? s.staff.cookie,
    { number: String(nextNumber), ...(options.ready ? { ready: true } : {}) },
  );
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

const action = (orderId: string, name: string, cookie = s.staff.cookie, payload?: unknown) =>
  call("POST", `/v1/orders/${orderId}/${name}`, cookie, payload);

/** Commits a pending READY now, as the worker job would at the end of the window. */
async function commitNow(orderId: string) {
  const [row] = await ctx.db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
  const at = row?.readyPendingUntil ?? new Date();
  const result = await applyOrderTransition(ctx.db, orderId, (st) => commitReady(st, at, system));
  expect(result.ok).toBe(true);
}

describe("signed out", () => {
  it.each([
    ["GET", "/v1/branches/00000000-0000-4000-8000-000000000000/orders"],
    ["POST", "/v1/branches/00000000-0000-4000-8000-000000000000/orders"],
    ["POST", "/v1/orders/00000000-0000-4000-8000-000000000000/ready"],
    ["POST", "/v1/orders/00000000-0000-4000-8000-000000000000/undo"],
    ["POST", "/v1/orders/00000000-0000-4000-8000-000000000000/collected"],
    ["POST", "/v1/orders/00000000-0000-4000-8000-000000000000/cancel"],
    ["POST", "/v1/orders/00000000-0000-4000-8000-000000000000/recall"],
  ] as const)("%s %s answers 401", async (method, url) => {
    const res = await call(method, url, undefined, method === "POST" ? {} : undefined);
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe("unauthorized");
  });
});

describe("writes only from the web app", () => {
  it.each([
    ["another site", "https://evil.example"],
    ["no origin at all", undefined],
  ])("refuses a signed-in write from %s, and changes nothing", async (_label, origin) => {
    const order = await createOrder();
    const res = await ctx.app.inject({
      method: "POST",
      url: `/v1/orders/${order.id}/ready`,
      remoteAddress: freshIp(),
      headers: { cookie: s.staff.cookie, ...(origin ? { origin } : {}) },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("forbidden");
    const [row] = await ctx.db.select().from(schema.orders).where(eq(schema.orders.id, order.id));
    expect(row?.readyPendingUntil).toBeNull();
  });

  it("still lets the web app read from anywhere it runs (GET needs no origin)", async () => {
    const res = await ctx.app.inject({
      method: "GET",
      url: `/v1/branches/${s.branchA.id}/orders`,
      remoteAddress: freshIp(),
      headers: { cookie: s.staff.cookie },
    });
    expect(res.statusCode).toBe(200);
  });
});

describe("who may act on a branch's orders", () => {
  it.each(["owner", "manager", "staff"] as const)("%s of the branch can", async (who) => {
    const order = await createOrder({ cookie: s[who].cookie });
    const res = await action(order.id, "ready", s[who].cookie);
    expect(res.statusCode).toBe(202);
    const queue = await call("GET", `/v1/branches/${s.branchA.id}/orders`, s[who].cookie);
    expect(queue.statusCode).toBe(200);
  });

  it.each(["staffB", "outsider"] as const)(
    "%s gets 404 for the branch and its orders, as if they did not exist",
    async (who) => {
      const order = await createOrder();
      for (const name of ["ready", "undo", "collected", "recall"]) {
        const res = await action(order.id, name, s[who].cookie);
        expect(res.statusCode, name).toBe(404);
      }
      expect(
        (await action(order.id, "cancel", s[who].cookie, { confirmed: true, reason: "other" }))
          .statusCode,
      ).toBe(404);
      expect(
        (await call("GET", `/v1/branches/${s.branchA.id}/orders`, s[who].cookie)).statusCode,
      ).toBe(404);
      const create = await call("POST", `/v1/branches/${s.branchA.id}/orders`, s[who].cookie, {
        number: "5",
      });
      expect(create.statusCode).toBe(404);
      const [row] = await ctx.db.select().from(schema.orders).where(eq(schema.orders.id, order.id));
      expect(row?.readyPendingUntil).toBeNull();
    },
  );

  it("answers 404 for an unknown order and 400 for a malformed id", async () => {
    expect((await action("00000000-0000-4000-8000-000000000000", "ready")).statusCode).toBe(404);
    expect((await action("not-a-uuid", "ready")).statusCode).toBe(400);
  });
});

describe("create by number", () => {
  it("opens the order for today in the branch's time zone, with no customer token in the answer", async () => {
    const res = await call("POST", `/v1/branches/${s.branchA.id}/orders`, s.staff.cookie, {
      number: "#034",
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body).toMatchObject({ number: "034", status: "WAITING", readyPendingUntil: null });
    expect(body).not.toHaveProperty("publicToken");
    expect(JSON.stringify(body)).not.toMatch(/token/i);
  });

  it("returns the same shared order when the number is already open today", async () => {
    const first = await call("POST", `/v1/branches/${s.branchA.id}/orders`, s.staff.cookie, {
      number: "77",
    });
    const second = await call("POST", `/v1/branches/${s.branchA.id}/orders`, s.manager.cookie, {
      number: "077",
    });
    expect(second.statusCode).toBe(200);
    expect(second.json().id).toBe(first.json().id);
  });

  it.each(["1250", "abc", ""])("refuses %j, outside the branch's format", async (number) => {
    const res = await call("POST", `/v1/branches/${s.branchA.id}/orders`, s.staff.cookie, {
      number,
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("number_out_of_format");
  });

  it("with ready: true it opens the order and starts the same 3-second window", async () => {
    const before = Date.now();
    const order = await createOrder({ ready: true });
    expect(order.status).toBe("WAITING");
    const pendingUntil = new Date(order.readyPendingUntil).getTime();
    expect(pendingUntil - before).toBeGreaterThanOrEqual(READY_UNDO_WINDOW_MS - 50);
    expect(pendingUntil - before).toBeLessThanOrEqual(READY_UNDO_WINDOW_MS + 2_000);
    expect(await ctx.job(`commit-ready-${order.id}-${pendingUntil}`)).toBeTruthy();
  });
});

describe("READY and its 3-second window", () => {
  it("returns the server's window end and schedules exactly one commit job", async () => {
    const order = await createOrder();
    const res = await action(order.id, "ready");
    expect(res.statusCode).toBe(202);
    const pendingUntil = new Date(res.json().readyPendingUntil).getTime();
    const job = await ctx.job(`commit-ready-${order.id}-${pendingUntil}`);
    expect(job?.data).toEqual({ orderId: order.id, pendingUntil });
  });

  it("a second tap inside the window is refused with the existing end time", async () => {
    const order = await createOrder();
    const first = (await action(order.id, "ready")).json();
    const second = await action(order.id, "ready");
    expect(second.statusCode).toBe(409);
    expect(second.json()).toMatchObject({
      code: "ready_already_pending",
      readyPendingUntil: first.readyPendingUntil,
    });
  });

  it("undo inside the window drops it", async () => {
    const order = await createOrder();
    await action(order.id, "ready");
    const res = await action(order.id, "undo");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: "WAITING", readyPendingUntil: null });
  });

  it("undo after the commit is refused: 'Already sent'", async () => {
    const order = await createOrder();
    await action(order.id, "ready");
    await commitNow(order.id);
    const res = await action(order.id, "undo");
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("already_sent");
  });

  it("with a worker running, READY commits by itself when the window ends", async () => {
    const worker = createOrdersWorker(ctx.db, { log: silentLogger });
    try {
      const order = await createOrder();
      await action(order.id, "ready");
      const queue = async () =>
        (await call("GET", `/v1/branches/${s.branchA.id}/orders`, s.staff.cookie)).json() as {
          id: string;
          status: string;
        }[];
      expect((await queue()).find((o) => o.id === order.id)?.status).toBe("WAITING");
      let status = "WAITING";
      for (let i = 0; i < 100 && status !== "READY"; i += 1) {
        await new Promise((r) => setTimeout(r, 100));
        status = (await queue()).find((o) => o.id === order.id)?.status ?? "";
      }
      expect(status).toBe("READY");
    } finally {
      await worker.close();
    }
  });
});

describe("collected, its undo, recall and cancel", () => {
  async function readyOrder() {
    const order = await createOrder();
    await action(order.id, "ready");
    await commitNow(order.id);
    return order;
  }

  it("collected closes it; undo within 2 minutes reopens it", async () => {
    const order = await readyOrder();
    const done = await action(order.id, "collected");
    expect(done.statusCode).toBe(200);
    expect(done.json().status).toBe("COLLECTED");
    const reopened = await action(order.id, "undo");
    expect(reopened.statusCode).toBe(200);
    expect(reopened.json().status).toBe("READY");
  });

  it("collected is refused while WAITING", async () => {
    const order = await createOrder();
    const res = await action(order.id, "collected");
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("not_ready");
  });

  it("recall takes READY back to WAITING with no dialog, and records who did it", async () => {
    const order = await readyOrder();
    const res = await action(order.id, "recall", s.manager.cookie);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: "WAITING", recalled: true, onTheWay: false });
    const events = await ctx.db
      .select()
      .from(schema.orderEvents)
      .where(eq(schema.orderEvents.orderId, order.id));
    expect(events.at(-1)).toMatchObject({ type: "ready_recalled", actorUserId: s.manager.userId });
  });

  it("the customer never came: closed as not collected, with who did it, and no undo", async () => {
    const order = await readyOrder();
    const res = await action(order.id, "not-collected", s.manager.cookie);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: "EXPIRED", collectedAt: null });
    expect(res.json()).not.toHaveProperty("publicToken");
    const events = await ctx.db
      .select()
      .from(schema.orderEvents)
      .where(eq(schema.orderEvents.orderId, order.id));
    expect(events.at(-1)).toMatchObject({ type: "expired", actorUserId: s.manager.userId });
    const undo = await action(order.id, "undo");
    expect(undo.statusCode).toBe(409);
  });

  it("not collected is refused while the food isn't ready", async () => {
    const order = await createOrder();
    const res = await action(order.id, "not-collected");
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("not_ready");
  });

  it("recall is refused after COLLECTED", async () => {
    const order = await readyOrder();
    await action(order.id, "collected");
    const res = await action(order.id, "recall");
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("order_closed");
  });

  it("cancel needs the confirmation and one of the fixed reasons", async () => {
    const order = await createOrder();
    expect((await action(order.id, "cancel", s.staff.cookie, {})).statusCode).toBe(400);
    expect(
      (
        await action(order.id, "cancel", s.staff.cookie, {
          confirmed: true,
          reason: "Anna was rude",
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await action(order.id, "cancel", s.staff.cookie, { confirmed: false, reason: "other" }))
        .statusCode,
    ).toBe(400);
    const res = await action(order.id, "cancel", s.staff.cookie, {
      confirmed: true,
      reason: "out_of_stock",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe("CANCELLED");
  });

  it("cancel has no undo", async () => {
    const order = await createOrder();
    await action(order.id, "cancel", s.staff.cookie, { confirmed: true, reason: "other" });
    const res = await action(order.id, "undo");
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("order_closed");
  });
});

describe("the active queue", () => {
  it("lists open orders oldest first, with staff fields and never a customer token", async () => {
    const a = await createOrder();
    const b = await createOrder();
    await action(b.id, "ready");
    const closed = await createOrder();
    await action(closed.id, "cancel", s.staff.cookie, { confirmed: true, reason: "other" });

    const res = await call("GET", `/v1/branches/${s.branchA.id}/orders`, s.staff.cookie);
    expect(res.statusCode).toBe(200);
    const list = res.json() as { id: string; readyPendingUntil: string | null }[];
    const ids = list.map((o) => o.id);
    expect(ids.indexOf(a.id)).toBeLessThan(ids.indexOf(b.id));
    expect(ids).not.toContain(closed.id);
    expect(list.find((o) => o.id === b.id)?.readyPendingUntil).not.toBeNull();
    expect(JSON.stringify(list)).not.toMatch(/token/i);
  });

  it("shows only that branch's orders", async () => {
    const other = await createOrder({ branchId: s.branchB.id, cookie: s.staffB.cookie });
    const res = await call("GET", `/v1/branches/${s.branchA.id}/orders`, s.owner.cookie);
    expect((res.json() as { id: string }[]).map((o) => o.id)).not.toContain(other.id);
  });
});
