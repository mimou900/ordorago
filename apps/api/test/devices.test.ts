// Shared devices (Task 17): an owner or manager sets a tablet up once, then the tablet acts on
// one branch with its own key. Covers who may set one up, what the key can and cannot do,
// revoking it, and the order history naming the device.
import type { AddressInfo } from "node:net";
import { applyOrderTransition, eq, inArray, schema } from "@ordorago/db";
import { commitReady } from "@ordorago/shared/orders";
import { createLivePublisher } from "@ordorago/worker/live";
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
import { PREPARING_SHOWN_MS } from "../src/routes/devices.ts";
import { openSse, type SseClient } from "./sse.ts";

let ctx: TestContext;
let base: string;
const open: SseClient[] = [];
beforeAll(async () => {
  ctx = await buildTestApp({ live: { heartbeatMs: 150 } });
  await ctx.app.listen({ host: "127.0.0.1", port: 0 });
  base = `http://127.0.0.1:${(ctx.app.server.address() as AddressInfo).port}`;
  publishOutboxRow = createLivePublisher(ctx.db, ctx.redis, ctx.prefix);
});
let publishOutboxRow: ReturnType<typeof createLivePublisher>;
afterAll(async () => {
  for (const client of open) client.close();
  await ctx.close();
});

const unique = () => Math.random().toString(36).slice(2, 10);

function call(
  method: "GET" | "POST",
  url: string,
  options: { cookie?: string; key?: string; payload?: unknown; origin?: string | null } = {},
) {
  const origin = options.origin === undefined ? WEB_URL : options.origin;
  return ctx.app.inject({
    method,
    url,
    remoteAddress: freshIp(),
    headers: {
      ...(origin ? { origin } : {}),
      ...(options.cookie ? { cookie: options.cookie } : {}),
      ...(options.key ? { authorization: `Device ${options.key}` } : {}),
    },
    ...(options.payload === undefined ? {} : { payload: options.payload as object }),
  });
}

/** An owner with branches A and B; a manager and a staff member on A. */
async function setup() {
  const owner = await signIn(ctx, `owner-${unique()}@example.com`);
  const org = (
    await call("POST", "/v1/organizations", {
      cookie: owner.cookie,
      payload: { ...BUSINESS, name: "Kepykla", country: "lt" },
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
  const newBranch = async () =>
    (
      await call("POST", `/v1/organizations/${org.id}/branches`, {
        cookie: owner.cookie,
        payload: branchBody(),
      })
    ).json();
  const branchA = await newBranch();
  const branchB = await newBranch();
  const manager = await signIn(ctx, `manager-${unique()}@example.com`);
  const staff = await signIn(ctx, `staff-${unique()}@example.com`);
  await ctx.db.insert(schema.memberships).values([
    { userId: manager.userId, orgId: org.id, role: "manager", branchIds: [branchA.id] },
    { userId: staff.userId, orgId: org.id, role: "staff", branchIds: [branchA.id] },
  ]);
  return { owner, manager, staff, branchA, branchB };
}

let s: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => {
  s = await setup();
});

async function setUpDevice(
  options: { cookie?: string; branchId?: string; mode?: "queue" | "counter"; name?: string } = {},
) {
  const res = await call("POST", "/v1/devices", {
    cookie: options.cookie ?? s.owner.cookie,
    payload: {
      branchId: options.branchId ?? s.branchA.id,
      name: options.name ?? "Front counter",
      mode: options.mode ?? "queue",
    },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json() as { device: { id: string; name: string }; key: string };
}

let nextNumber = 300;
const keypad = (key: string, options: { branchId?: string; ready?: boolean } = {}) => {
  nextNumber += 1;
  return call("POST", `/v1/branches/${options.branchId ?? s.branchA.id}/orders`, {
    key,
    origin: null,
    payload: { number: String(nextNumber), ...(options.ready ? { ready: true } : {}) },
  });
};

describe("setting a device up", () => {
  it.each(["owner", "manager"] as const)(
    "the %s of the branch can; the key is shown once",
    async (who) => {
      const { device, key } = await setUpDevice({ cookie: s[who].cookie });
      expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(device).toMatchObject({
        name: "Front counter",
        mode: "queue",
        branchId: s.branchA.id,
      });
      // Only the hash is stored
      const [row] = await ctx.db
        .select()
        .from(schema.devices)
        .where(eq(schema.devices.id, device.id));
      expect(row?.keyHash).toMatch(/^[0-9a-f]{64}$/);
      expect(JSON.stringify(row)).not.toContain(key);
      // The device list never shows a key or its hash
      const list = await call("GET", `/v1/branches/${s.branchA.id}/devices`, {
        cookie: s.owner.cookie,
      });
      expect(list.body).not.toContain(key);
      expect(list.body).not.toContain(row?.keyHash);
    },
  );

  it("staff members can't, and nobody can for a branch they don't manage", async () => {
    const asStaff = await call("POST", "/v1/devices", {
      cookie: s.staff.cookie,
      payload: { branchId: s.branchA.id, name: "Mine", mode: "queue" },
    });
    expect(asStaff.statusCode).toBe(403);
    const otherBranch = await call("POST", "/v1/devices", {
      cookie: s.manager.cookie,
      payload: { branchId: s.branchB.id, name: "Theirs", mode: "queue" },
    });
    expect(otherBranch.statusCode).toBe(404);
  });

  it("needs a signed-in person, from the web app", async () => {
    const payload = { branchId: s.branchA.id, name: "X", mode: "queue" };
    expect((await call("POST", "/v1/devices", { payload })).statusCode).toBe(401);
    const crossSite = await call("POST", "/v1/devices", {
      cookie: s.owner.cookie,
      origin: "https://evil.example",
      payload,
    });
    expect(crossSite.statusCode).toBe(403);
  });

  it("a device key can't set up more devices", async () => {
    const { key } = await setUpDevice();
    const res = await call("POST", "/v1/devices", {
      key,
      payload: { branchId: s.branchA.id, name: "Copy", mode: "queue" },
    });
    expect(res.statusCode).toBe(401);
  });

  it("refuses an empty or very long name", async () => {
    for (const name of ["", "   ", "x".repeat(61)]) {
      const res = await call("POST", "/v1/devices", {
        cookie: s.owner.cookie,
        payload: { branchId: s.branchA.id, name, mode: "queue" },
      });
      expect(res.statusCode).toBe(400);
    }
  });
});

describe("what a queue device can do", () => {
  it("tells the tablet its name and branch", async () => {
    const { key } = await setUpDevice({ name: "Kitchen" });
    const res = await call("GET", "/v1/device", { key });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      device: { name: "Kitchen", mode: "queue" },
      branch: { id: s.branchA.id, settings: { numberFormat: { kind: "range" } } },
    });
  });

  it("tells the screen the restaurant's name and what it cooks, and nothing else about it", async () => {
    const { key } = await setUpDevice();
    const place = async () => (await call("GET", "/v1/device", { key })).json().restaurant;
    const org = eq(schema.organizations.id, s.branchA.orgId);
    const [row] = await ctx.db.select().from(schema.organizations).where(org);
    expect(await place()).toEqual({ name: row?.name, look: null });
    await ctx.db
      .update(schema.organizations)
      .set({ foodKind: "pizza", moreFoods: ["burger"] })
      .where(org);
    expect(await place()).toEqual({
      name: row?.name,
      look: { foodKind: "pizza", also: ["burger"], dish: null, tint: null },
    });
    await ctx.db.update(schema.organizations).set({ foodKind: null, moreFoods: [] }).where(org);
  });

  it("runs the whole flow on its branch, and the history names the device", async () => {
    const { device, key } = await setUpDevice();
    const created = await keypad(key, { ready: true });
    expect(created.statusCode, created.body).toBe(201);
    const order = created.json();
    expect(order.readyPendingUntil).not.toBeNull();
    const undo = await call("POST", `/v1/orders/${order.id}/undo`, { key });
    expect(undo.statusCode).toBe(200);
    const queue = await call("GET", `/v1/branches/${s.branchA.id}/orders`, { key });
    expect(queue.json().map((o: { id: string }) => o.id)).toContain(order.id);

    const events = await ctx.db
      .select()
      .from(schema.orderEvents)
      .where(eq(schema.orderEvents.orderId, order.id));
    expect(events.length).toBeGreaterThanOrEqual(3);
    for (const event of events) {
      expect(event).toMatchObject({
        actorKind: "staff",
        actorDeviceId: device.id,
        actorUserId: null,
      });
    }
  });

  it("sees nothing of another branch (404, as if it did not exist)", async () => {
    const { key } = await setUpDevice();
    expect((await keypad(key, { branchId: s.branchB.id })).statusCode).toBe(404);
    const theirs = await call("POST", `/v1/branches/${s.branchB.id}/orders`, {
      cookie: s.owner.cookie,
      payload: { number: "77" },
    });
    const res = await call("POST", `/v1/orders/${theirs.json().id}/ready`, { key });
    expect(res.statusCode).toBe(404);
    expect((await call("GET", `/v1/branches/${s.branchB.id}/orders`, { key })).statusCode).toBe(
      404,
    );
  });

  it("can't cancel without a staff PIN (staff-pins.test.ts covers the PIN)", async () => {
    const { key } = await setUpDevice();
    const order = (await keypad(key)).json();
    const res = await call("POST", `/v1/orders/${order.id}/cancel`, {
      key,
      payload: { confirmed: true, reason: "other" },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("pin_required");
  });

  it("can't use owner endpoints", async () => {
    const { key } = await setUpDevice();
    expect((await call("GET", "/v1/branches", { key })).statusCode).toBe(401);
    expect((await call("GET", `/v1/branches/${s.branchA.id}/devices`, { key })).statusCode).toBe(
      401,
    );
  });

  it("follows the live queue with its key in a header", async () => {
    const { key } = await setUpDevice();
    const client = await openSse(`${base}/v1/branches/${s.branchA.id}/stream`, {
      authorization: `Device ${key}`,
    });
    open.push(client);
    expect(client.status).toBe(200);
    expect((await client.next(3_000))?.event).toBe("queue");
    const order = (await keypad(key)).json();
    const event = await client.next(3_000);
    // Left open: the server ends it on close, as browsers see on a deploy
    expect(event).toMatchObject({ event: "order", data: { id: order.id, status: "WAITING" } });
  });

  it("the browser may send the key from the web app only (CORS)", async () => {
    const preflight = (origin: string) =>
      ctx.app.inject({
        method: "OPTIONS",
        url: `/v1/branches/${s.branchA.id}/orders`,
        remoteAddress: freshIp(),
        headers: {
          origin,
          "access-control-request-method": "POST",
          "access-control-request-headers": "authorization,content-type",
        },
      });
    const ours = await preflight(WEB_URL);
    expect(ours.headers["access-control-allow-origin"]).toBe(WEB_URL);
    const theirs = await preflight("https://evil.example");
    expect(theirs.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("keys that don't work", () => {
  it.each([
    ["a malformed header", "Device short"],
    ["an unknown key", `Device ${"a".repeat(43)}`],
    ["another scheme", "Bearer abc"],
  ])("%s gets 401", async (_label, authorization) => {
    const res = await ctx.app.inject({
      method: "GET",
      url: `/v1/branches/${s.branchA.id}/orders`,
      remoteAddress: freshIp(),
      headers: { authorization },
    });
    expect(res.statusCode).toBe(401);
  });

  it("a counter screen can't act on orders", async () => {
    const { key } = await setUpDevice({ mode: "counter" });
    expect((await call("GET", "/v1/device", { key })).statusCode).toBe(200);
    expect((await keypad(key)).statusCode).toBe(403);
    expect((await call("GET", `/v1/branches/${s.branchA.id}/orders`, { key })).statusCode).toBe(
      403,
    );
  });

  it("a revoked key stops working at once, and leaves the device list", async () => {
    const { device, key } = await setUpDevice();
    expect((await keypad(key)).statusCode).toBe(201);
    // Staff can't sign a device out; the manager of another branch sees nothing
    const asStaff = await call("POST", `/v1/devices/${device.id}/revoke`, {
      cookie: s.staff.cookie,
    });
    expect(asStaff.statusCode).toBe(403);
    const revoked = await call("POST", `/v1/devices/${device.id}/revoke`, {
      cookie: s.manager.cookie,
    });
    expect(revoked.statusCode).toBe(204);
    expect((await keypad(key)).statusCode).toBe(401);
    expect((await call("GET", "/v1/device", { key })).statusCode).toBe(401);
    const list = await call("GET", `/v1/branches/${s.branchA.id}/devices`, {
      cookie: s.owner.cookie,
    });
    expect(list.json().map((d: { id: string }) => d.id)).not.toContain(device.id);
  });

  it("revoking a device ends its open live stream", async () => {
    const { device, key } = await setUpDevice();
    const client = await openSse(`${base}/v1/branches/${s.branchA.id}/stream`, {
      authorization: `Device ${key}`,
    });
    open.push(client);
    expect((await client.next(3_000))?.event).toBe("queue");
    await call("POST", `/v1/devices/${device.id}/revoke`, { cookie: s.owner.cookie });
    // The test app checks at its heartbeat (150 ms); production every 30 s
    await Promise.race([
      client.ended,
      new Promise((_, reject) => setTimeout(() => reject(new Error("still open")), 3_000)),
    ]);
  });

  it("revoking someone else's device answers 404", async () => {
    const { device } = await setUpDevice({ branchId: s.branchB.id });
    const res = await call("POST", `/v1/devices/${device.id}/revoke`, { cookie: s.manager.cookie });
    expect(res.statusCode).toBe(404);
  });

  it("records when the device was last used", async () => {
    const { device, key } = await setUpDevice();
    await call("GET", "/v1/device", { key });
    const [row] = await ctx.db
      .select()
      .from(schema.devices)
      .where(eq(schema.devices.id, device.id));
    expect(row?.lastSeenAt).toBeInstanceOf(Date);
  });
});

describe("the counter screen (frames C1 to C3)", () => {
  /** The window ends and the commit is published, as the worker does. */
  async function commit(orderId: string) {
    const [row] = await ctx.db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
    const at = row?.readyPendingUntil ?? new Date();
    const result = await applyOrderTransition(ctx.db, orderId, (st) =>
      commitReady(st, at, { kind: "system" }),
    );
    expect(result.ok).toBe(true);
    const rows = await ctx.db
      .select()
      .from(schema.outbox)
      .where(eq(schema.outbox.orderId, orderId))
      .orderBy(schema.outbox.id);
    await publishOutboxRow(rows.at(-1) as (typeof rows)[number]);
  }

  it("tells the screen its location's counter code for the QR", async () => {
    const { key } = await setUpDevice({ mode: "counter" });
    const res = await call("GET", "/v1/device", { key });
    expect(res.json().counterCode).toMatch(/^[a-z0-9]{8}$/);
  });

  it("shows READY numbers, oldest first, and those being prepared; never the pending window, ids or tokens", async () => {
    const branch = (
      await call("POST", `/v1/organizations/${s.branchA.orgId}/branches`, {
        cookie: s.owner.cookie,
        payload: {
          name: "Counter",
          slug: `counter-${unique()}`,
          timezone: "Europe/Vilnius",
          defaultLocale: "lt",
          pickupText: "Prie prekystalio",
          settings: { languages: ["lt", "en"], numberFormat: { kind: "range", min: 1, max: 999 } },
        },
      })
    ).json();
    const queueKey = (await setUpDevice({ branchId: branch.id })).key;
    const counterKey = (await setUpDevice({ branchId: branch.id, mode: "counter" })).key;
    const screen = await openSse(`${base}/v1/device/counter`, {
      authorization: `Device ${counterKey}`,
    });
    open.push(screen);
    expect(await screen.next(3_000)).toMatchObject({
      event: "numbers",
      data: { numbers: [], preparing: [] },
    });

    const first = (await keypad(queueKey, { branchId: branch.id, ready: true })).json();
    const second = (await keypad(queueKey, { branchId: branch.id, ready: true })).json();
    // The pending window is staff-only: until it ends, both are only being prepared
    type Lists = { numbers: string[]; preparing: string[] };
    let seen: Lists = { numbers: [], preparing: [] };
    while (seen.preparing.length < 2) {
      const event = await screen.next(3_000);
      expect(event).not.toBeNull();
      seen = event?.data as Lists;
      expect(seen.numbers).toEqual([]);
    }
    expect(seen.preparing).toEqual([first.number, second.number]);
    expect(await screen.next(400)).toBeNull();
    await commit(second.id);
    expect(await screen.next(3_000)).toMatchObject({
      data: { numbers: [second.number], preparing: [first.number] },
    });
    // READY time is the end of each tap's window: the earlier tap stays first
    await commit(first.id);
    const both = await screen.next(3_000);
    expect(both).toMatchObject({ data: { numbers: [first.number, second.number], preparing: [] } });
    // Collected leaves the screen
    expect(
      (await call("POST", `/v1/orders/${second.id}/collected`, { key: queueKey })).statusCode,
    ).toBe(200);
    await commit(second.id).catch(() => undefined);
    const rows = await ctx.db
      .select()
      .from(schema.outbox)
      .where(eq(schema.outbox.orderId, second.id))
      .orderBy(schema.outbox.id);
    await publishOutboxRow(rows.at(-1) as (typeof rows)[number]);
    expect(await screen.next(3_000)).toMatchObject({ data: { numbers: [first.number] } });
    const text = JSON.stringify(screen.events);
    expect(text).not.toContain(first.id);
    expect(text).not.toContain("publicToken");
  });

  it("leaves out numbers waiting for hours, but never a READY one", async () => {
    const { key } = await setUpDevice({ mode: "counter" });
    const queueKey = (await setUpDevice()).key;
    const old = (await keypad(queueKey, { ready: false })).json();
    const oldReady = (await keypad(queueKey, { ready: true })).json();
    await commit(oldReady.id);
    const recent = (await keypad(queueKey, { ready: false })).json();
    await ctx.db
      .update(schema.orders)
      .set({ createdAt: new Date(Date.now() - PREPARING_SHOWN_MS - 1_000) })
      .where(inArray(schema.orders.id, [old.id, oldReady.id]));
    const screen = await openSse(`${base}/v1/device/counter`, { authorization: `Device ${key}` });
    open.push(screen);
    const lists = (await screen.next(3_000))?.data as { numbers: string[]; preparing: string[] };
    expect(lists.preparing).toContain(recent.number);
    expect(lists.preparing).not.toContain(old.number);
    expect(lists.numbers).toContain(oldReady.number);
  });

  it("only a counter screen's key opens it", async () => {
    const queue = await setUpDevice();
    const res = await openSse(`${base}/v1/device/counter`, {
      authorization: `Device ${queue.key}`,
    });
    open.push(res);
    expect(res.status).toBe(403);
    const none = await openSse(`${base}/v1/device/counter`);
    open.push(none);
    expect(none.status).toBe(401);
  });

  it("a revoked screen loses its stream", async () => {
    const { device, key } = await setUpDevice({ mode: "counter" });
    const screen = await openSse(`${base}/v1/device/counter`, { authorization: `Device ${key}` });
    open.push(screen);
    expect((await screen.next(3_000))?.event).toBe("numbers");
    await call("POST", `/v1/devices/${device.id}/revoke`, { cookie: s.owner.cookie });
    await Promise.race([
      screen.ended,
      new Promise((_, reject) => setTimeout(() => reject(new Error("still open")), 3_000)),
    ]);
  });
});
