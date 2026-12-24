// Staff PINs (Task 17b): who may manage them, cancelling on a shared tablet with a PIN, the
// lockout after wrong PINs, today's history, and the per-branch cap on new customer orders.
import { eq, schema } from "@ordorago/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addressGroup } from "../src/routes/public.ts";
import { MAX_PIN_FAILURES } from "../src/staff-pins.ts";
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
  ctx = await buildTestApp({ newOrdersPerMinute: 3 });
});
afterAll(async () => {
  await ctx.close();
});

const unique = () => Math.random().toString(36).slice(2, 10);

function call(
  method: "GET" | "POST",
  url: string,
  options: { cookie?: string; key?: string; payload?: unknown } = {},
) {
  return ctx.app.inject({
    method,
    url,
    remoteAddress: freshIp(),
    headers: {
      origin: WEB_URL,
      ...(options.cookie ? { cookie: options.cookie } : {}),
      ...(options.key ? { authorization: `Device ${options.key}` } : {}),
    },
    ...(options.payload === undefined ? {} : { payload: options.payload as object }),
  });
}

async function setup() {
  const owner = await signIn(ctx, `owner-${unique()}@example.com`);
  const org = (
    await call("POST", "/v1/organizations", {
      cookie: owner.cookie,
      payload: { ...BUSINESS, name: "Kepykla", country: "lt" },
    })
  ).json();
  await approveOrg(ctx, org.id);
  const newBranch = async () =>
    (
      await call("POST", `/v1/organizations/${org.id}/branches`, {
        cookie: owner.cookie,
        payload: {
          name: "Vilnius",
          slug: `vilnius-${unique()}`,
          timezone: "Europe/Vilnius",
          defaultLocale: "lt",
          pickupText: "Prie prekystalio",
          settings: { languages: ["lt", "en"], numberFormat: { kind: "range", min: 1, max: 999 } },
        },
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

async function deviceKey(branchId = s.branchA.id) {
  const res = await call("POST", "/v1/devices", {
    cookie: s.owner.cookie,
    payload: { branchId, name: "Front", mode: "queue" },
  });
  return (res.json() as { key: string }).key;
}

let nextPin = 1000;
async function addPin(name: string, branchId = s.branchA.id) {
  nextPin += 1;
  const pin = String(nextPin);
  const res = await call("POST", `/v1/branches/${branchId}/staff-pins`, {
    cookie: s.owner.cookie,
    payload: { displayName: name, pin },
  });
  expect(res.statusCode, res.body).toBe(201);
  return { ...(res.json() as { id: string }), pin };
}

let nextNumber = 500;
async function openOrder(key: string, branchId = s.branchA.id) {
  nextNumber += 1;
  const res = await call("POST", `/v1/branches/${branchId}/orders`, {
    key,
    payload: { number: String(nextNumber) },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json() as { id: string; number: string };
}

const cancelWith = (key: string, orderId: string, pin?: string) =>
  call("POST", `/v1/orders/${orderId}/cancel`, {
    key,
    payload: { confirmed: true, reason: "out_of_stock", ...(pin ? { pin } : {}) },
  });

describe("managing PINs", () => {
  it("owners and the branch's manager add PINs; the list never shows a PIN or its hash", async () => {
    const res = await call("POST", `/v1/branches/${s.branchA.id}/staff-pins`, {
      cookie: s.manager.cookie,
      payload: { displayName: "  Anna ", pin: "4821" },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ displayName: "Anna", branchId: s.branchA.id });
    const list = await call("GET", `/v1/branches/${s.branchA.id}/staff-pins`, {
      cookie: s.owner.cookie,
    });
    expect(list.json().map((p: { displayName: string }) => p.displayName)).toContain("Anna");
    const [row] = await ctx.db
      .select()
      .from(schema.staffPins)
      .where(eq(schema.staffPins.id, res.json().id));
    expect(row?.pinHash).not.toContain("4821");
    expect(list.body).not.toContain("4821");
    expect(list.body).not.toContain(row?.pinHash);
  });

  it("a PIN is unique within a branch while active, and free again once removed", async () => {
    const first = await addPin("Tomas");
    const again = await call("POST", `/v1/branches/${s.branchA.id}/staff-pins`, {
      cookie: s.owner.cookie,
      payload: { displayName: "Greta", pin: first.pin },
    });
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe("pin_taken");
    // The same PIN on another branch is someone else's
    const elsewhere = await call("POST", `/v1/branches/${s.branchB.id}/staff-pins`, {
      cookie: s.owner.cookie,
      payload: { displayName: "Greta", pin: first.pin },
    });
    expect(elsewhere.statusCode).toBe(201);
    const removed = await call("POST", `/v1/staff-pins/${first.id}/remove`, {
      cookie: s.manager.cookie,
    });
    expect(removed.statusCode).toBe(204);
    const reused = await call("POST", `/v1/branches/${s.branchA.id}/staff-pins`, {
      cookie: s.owner.cookie,
      payload: { displayName: "Greta", pin: first.pin },
    });
    expect(reused.statusCode).toBe(201);
  });

  it("staff members, other managers and devices can't manage PINs", async () => {
    const payload = { displayName: "X", pin: "1111" };
    const url = `/v1/branches/${s.branchA.id}/staff-pins`;
    expect((await call("POST", url, { cookie: s.staff.cookie, payload })).statusCode).toBe(403);
    expect((await call("GET", url, { cookie: s.staff.cookie })).statusCode).toBe(403);
    const otherBranch = `/v1/branches/${s.branchB.id}/staff-pins`;
    expect(
      (await call("POST", otherBranch, { cookie: s.manager.cookie, payload })).statusCode,
    ).toBe(404);
    const key = await deviceKey();
    expect((await call("GET", url, { key })).statusCode).toBe(401);
    const pin = await addPin("Ona", s.branchB.id);
    const res = await call("POST", `/v1/staff-pins/${pin.id}/remove`, { cookie: s.manager.cookie });
    expect(res.statusCode).toBe(404);
  });

  it("one person can add only 10 PINs per 10 minutes, so PINs can't be found by trying", async () => {
    const limited = await buildTestApp({ pinsPerWindow: 10 });
    try {
      const owner = await signIn(limited, `owner-${unique()}@example.com`);
      const post = (url: string, payload: unknown) =>
        limited.app.inject({
          method: "POST",
          url,
          remoteAddress: freshIp(),
          headers: { origin: WEB_URL, cookie: owner.cookie },
          payload: payload as object,
        });
      const org = (
        await post("/v1/organizations", { ...BUSINESS, name: "K", country: "lt" })
      ).json();
      await approveOrg(ctx, org.id);
      const branch = (
        await post(`/v1/organizations/${org.id}/branches`, {
          name: "V",
          slug: `v-${unique()}`,
          timezone: "Europe/Vilnius",
          defaultLocale: "lt",
          pickupText: "Prie prekystalio",
          settings: { languages: ["lt"], numberFormat: { kind: "range", min: 1, max: 999 } },
        })
      ).json();
      const url = `/v1/branches/${branch.id}/staff-pins`;
      // "Already used" answers count too: they are what would give PINs away
      expect((await post(url, { displayName: "A", pin: "1000" })).statusCode).toBe(201);
      for (let i = 0; i < 9; i += 1) {
        expect((await post(url, { displayName: "B", pin: "1000" })).statusCode).toBe(409);
      }
      const eleventh = await post(url, { displayName: "C", pin: "2000" });
      expect(eleventh.statusCode).toBe(429);
      // Changing a PIN answers "already used" too, so it shares the same count
      const [row] = await limited.db
        .select()
        .from(schema.staffPins)
        .where(eq(schema.staffPins.branchId, branch.id));
      const change = await post(`/v1/staff-pins/${row?.id}/pin`, { pin: "2000" });
      expect(change.statusCode).toBe(429);
    } finally {
      await limited.close();
    }
  });

  it("the team page lists who signs in, who has a PIN, and the last cancellation", async () => {
    const lukas = await addPin("Lukas");
    const key = await deviceKey();
    const order = await openOrder(key);
    expect((await cancelWith(key, order.id, lukas.pin)).statusCode).toBe(200);
    const res = await call("GET", `/v1/branches/${s.branchA.id}/team`, {
      cookie: s.manager.cookie,
    });
    expect(res.statusCode, res.body).toBe(200);
    const team = res.json();
    expect(team.people.map((p: { role: string }) => p.role)).toEqual(["owner", "manager"]);
    expect(team.staff.map((p: { displayName: string }) => p.displayName)).toContain("Lukas");
    expect(team.lastCancelled).toMatchObject({ name: "Lukas", number: order.number });
    expect(res.body).not.toContain("pinHash");
    // A manager doesn't see the owner's email; the owner does
    expect(team.people[0].name).toBeNull();
    const own = await call("GET", `/v1/branches/${s.branchA.id}/team`, { cookie: s.owner.cookie });
    expect(own.json().people[0].name).toContain("@");
    const other = await call("GET", `/v1/branches/${s.branchB.id}/team`, {
      cookie: s.manager.cookie,
    });
    expect([403, 404]).toContain(other.statusCode);
  });

  it("a new PIN replaces the old one at once, and can't be a colleague's", async () => {
    const [vida, jonas] = [await addPin("Vida"), await addPin("Jonas")];
    const key = await deviceKey();
    const change = (pin: string, cookie = s.owner.cookie) =>
      call("POST", `/v1/staff-pins/${vida.id}/pin`, { cookie, payload: { pin } });
    expect((await change(jonas.pin)).json()).toMatchObject({ code: "pin_taken" });
    const fresh = await change("7294", s.manager.cookie);
    expect(fresh.statusCode).toBe(200);
    // Who set this PIN is on record, and the old one can't be brought back
    const [row] = await ctx.db
      .select()
      .from(schema.staffPins)
      .where(eq(schema.staffPins.id, fresh.json().id));
    expect(row).toMatchObject({ displayName: "Vida", createdByUserId: s.manager.userId });
    const undo = await call("POST", `/v1/staff-pins/${vida.id}/restore`, {
      cookie: s.owner.cookie,
    });
    expect(undo.statusCode).toBe(404);
    const order = await openOrder(key);
    expect((await cancelWith(key, order.id, vida.pin)).statusCode).toBe(403);
    expect((await cancelWith(key, order.id, "7294")).statusCode).toBe(200);
  });

  it("removing someone can be undone, unless their PIN was given away", async () => {
    const mantas = await addPin("Mantas");
    const act = (what: string) =>
      call("POST", `/v1/staff-pins/${mantas.id}/${what}`, { cookie: s.owner.cookie });
    expect((await act("remove")).statusCode).toBe(204);
    expect((await act("restore")).statusCode).toBe(200);
    const key = await deviceKey();
    const order = await openOrder(key);
    expect((await cancelWith(key, order.id, mantas.pin)).statusCode).toBe(200);

    await act("remove");
    const reuse = await call("POST", `/v1/branches/${s.branchA.id}/staff-pins`, {
      cookie: s.owner.cookie,
      payload: { displayName: "Rasa", pin: mantas.pin },
    });
    expect(reuse.statusCode).toBe(201);
    expect((await act("restore")).json()).toMatchObject({ code: "pin_taken" });

    // Long ago is not an undo
    await call("POST", `/v1/staff-pins/${reuse.json().id}/remove`, { cookie: s.owner.cookie });
    await ctx.db
      .update(schema.staffPins)
      .set({ removedAt: new Date(Date.now() - 11 * 60_000) })
      .where(eq(schema.staffPins.id, mantas.id));
    expect((await act("restore")).statusCode).toBe(404);
  });

  it("a manager of another location can't change or bring back a PIN", async () => {
    const pin = await addPin("Elsewhere", s.branchB.id);
    for (const [what, payload] of [
      ["pin", { pin: "8391" }],
      ["restore", undefined],
    ] as const) {
      const res = await call("POST", `/v1/staff-pins/${pin.id}/${what}`, {
        cookie: s.manager.cookie,
        ...(payload ? { payload } : {}),
      });
      expect([403, 404]).toContain(res.statusCode);
    }
  });

  it("refuses PINs that aren't 4 digits and empty names", async () => {
    const url = `/v1/branches/${s.branchA.id}/staff-pins`;
    for (const payload of [
      { displayName: "A", pin: "123" },
      { displayName: "A", pin: "12345" },
      { displayName: "A", pin: "12a4" },
      { displayName: " ", pin: "1234" },
    ]) {
      expect((await call("POST", url, { cookie: s.owner.cookie, payload })).statusCode).toBe(400);
    }
  });
});

describe("cancelling on a shared tablet", () => {
  it("the right PIN cancels, and the history names the tablet and the person", async () => {
    const key = await deviceKey();
    const anna = await addPin("Anna K");
    const order = await openOrder(key);
    const res = await cancelWith(key, order.id, anna.pin);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().status).toBe("CANCELLED");
    const events = await ctx.db
      .select()
      .from(schema.orderEvents)
      .where(eq(schema.orderEvents.orderId, order.id));
    expect(events.at(-1)).toMatchObject({
      type: "cancelled",
      actorKind: "staff",
      actorStaffPinId: anna.id,
      actorUserId: null,
    });
    expect(events.at(-1)?.actorDeviceId).not.toBeNull();
    // No name in the event payload: payloads stay free of personal data
    expect(JSON.stringify(events.at(-1)?.payload)).not.toContain("Anna");
  });

  it("no PIN, a wrong PIN, a removed PIN or another branch's PIN cancels nothing", async () => {
    const key = await deviceKey();
    const order = await openOrder(key);
    expect((await cancelWith(key, order.id)).json().code).toBe("pin_required");
    const wrong = await cancelWith(key, order.id, "0000");
    expect(wrong.statusCode).toBe(403);
    expect(wrong.json()).toMatchObject({ code: "pin_wrong", attemptsLeft: MAX_PIN_FAILURES - 1 });
    const removed = await addPin("Gone");
    await call("POST", `/v1/staff-pins/${removed.id}/remove`, { cookie: s.owner.cookie });
    expect((await cancelWith(key, order.id, removed.pin)).json().code).toBe("pin_wrong");
    const theirs = await addPin("Elsewhere", s.branchB.id);
    expect((await cancelWith(key, order.id, theirs.pin)).json().code).toBe("pin_wrong");
    const [row] = await ctx.db.select().from(schema.orders).where(eq(schema.orders.id, order.id));
    expect(row?.status).toBe("WAITING");
  });

  it("after 5 wrong PINs the tablet waits, even for the right PIN; other tablets don't", async () => {
    const key = await deviceKey();
    const person = await addPin("Lukas");
    const order = await openOrder(key);
    for (let i = 0; i < MAX_PIN_FAILURES - 1; i += 1) {
      expect((await cancelWith(key, order.id, "9999")).statusCode).toBe(403);
    }
    const fifth = await cancelWith(key, order.id, "9999");
    expect(fifth.statusCode).toBe(429);
    expect(fifth.json().code).toBe("pin_locked");
    expect(fifth.json().retryAfterSeconds).toBeGreaterThan(0);
    const right = await cancelWith(key, order.id, person.pin);
    expect(right.statusCode).toBe(429);
    const other = await deviceKey();
    expect((await cancelWith(other, order.id, person.pin)).statusCode).toBe(200);
  });

  it("wrong PINs sent at the same moment still get only 5 tries in all", async () => {
    const key = await deviceKey();
    const person = await addPin("Rasa");
    const order = await openOrder(key);
    const results = await Promise.all(
      Array.from({ length: 12 }, () => cancelWith(key, order.id, "9998")),
    );
    const codes = results.map((r) => r.json().code);
    expect(codes.filter((c) => c === "pin_wrong").length).toBeLessThanOrEqual(MAX_PIN_FAILURES - 1);
    expect(codes.filter((c) => c === "pin_locked").length).toBeGreaterThanOrEqual(
      12 - MAX_PIN_FAILURES + 1,
    );
    expect((await cancelWith(key, order.id, person.pin)).statusCode).toBe(429);
  });

  it("an order on another branch answers 404 before any PIN is tried or counted", async () => {
    const key = await deviceKey();
    const otherKey = await deviceKey(s.branchB.id);
    const theirs = await openOrder(otherKey, s.branchB.id);
    for (let i = 0; i < MAX_PIN_FAILURES + 1; i += 1) {
      expect((await cancelWith(key, theirs.id, "0000")).statusCode).toBe(404);
    }
    // Not locked: the 404s counted nothing
    const mine = await openOrder(key);
    expect((await cancelWith(key, mine.id, "0000")).json().attemptsLeft).toBe(MAX_PIN_FAILURES - 1);
  });

  it("a signed-in owner still cancels without a PIN", async () => {
    const key = await deviceKey();
    const order = await openOrder(key);
    const res = await call("POST", `/v1/orders/${order.id}/cancel`, {
      cookie: s.owner.cookie,
      payload: { confirmed: true, reason: "other" },
    });
    expect(res.statusCode).toBe(200);
  });
});

describe("history", () => {
  it("lists today's closed orders on the branch, newest first, never open ones", async () => {
    const key = await deviceKey();
    const open = await openOrder(key);
    const first = await openOrder(key);
    const second = await openOrder(key);
    await call("POST", `/v1/orders/${first.id}/cancel`, {
      cookie: s.owner.cookie,
      payload: { confirmed: true, reason: "other" },
    });
    await call("POST", `/v1/orders/${second.id}/cancel`, {
      cookie: s.owner.cookie,
      payload: { confirmed: true, reason: "other" },
    });
    const res = await call("GET", `/v1/branches/${s.branchA.id}/orders/closed`, { key });
    expect(res.statusCode).toBe(200);
    const ids = res.json().map((o: { id: string }) => o.id);
    expect(ids.indexOf(second.id)).toBeLessThan(ids.indexOf(first.id));
    expect(ids).not.toContain(open.id);
    expect(res.json()[0]).toHaveProperty("closedAt");
    expect(res.body).not.toContain("publicToken");
    const otherKey = await deviceKey(s.branchB.id);
    expect(
      (await call("GET", `/v1/branches/${s.branchA.id}/orders/closed`, { key: otherKey }))
        .statusCode,
    ).toBe(404);
  });
});

describe("spam cap on the customer page (decision 39)", () => {
  it("over the cap, the address that flooded is refused; other customers and joins get in", async () => {
    const [qr] = await ctx.db
      .select()
      .from(schema.qrCodes)
      .where(eq(schema.qrCodes.branchId, s.branchB.id));
    const connect = (number: string, ip: string) =>
      ctx.app.inject({
        method: "POST",
        url: `/v1/public/branches/${qr?.shortCode}/connect`,
        remoteAddress: ip,
        headers: { origin: WEB_URL },
        payload: { number },
      });
    const flooder = freshIp();
    // The test app allows 3 new orders a minute per branch
    for (const n of ["11", "12", "13"]) expect((await connect(n, flooder)).statusCode).toBe(201);
    const fourth = await connect("14", flooder);
    expect(fourth.statusCode).toBe(429);
    expect(fourth.json().code).toBe("branch_busy");
    // Joining an open order is never limited
    expect((await connect("12", flooder)).statusCode).toBe(200);
    // A customer who hasn't opened anything here still gets in
    expect((await connect("15", freshIp())).statusCode).toBe(201);
    const key = await deviceKey(s.branchB.id);
    expect((await openOrder(key, s.branchB.id)).id).toBeTruthy();
  });

  async function freshBranchCode() {
    const branch = (
      await call("POST", `/v1/organizations/${s.branchA.orgId}/branches`, {
        cookie: s.owner.cookie,
        payload: {
          name: "Kaunas",
          slug: `kaunas-${unique()}`,
          timezone: "Europe/Vilnius",
          defaultLocale: "lt",
          pickupText: "Prie prekystalio",
          settings: { languages: ["lt"], numberFormat: { kind: "range", min: 1, max: 999 } },
        },
      })
    ).json();
    const [qr] = await ctx.db
      .select()
      .from(schema.qrCodes)
      .where(eq(schema.qrCodes.branchId, branch.id));
    return (number: string, ip: string) =>
      ctx.app.inject({
        method: "POST",
        url: `/v1/public/branches/${qr?.shortCode}/connect`,
        remoteAddress: ip,
        headers: { origin: WEB_URL },
        payload: { number },
      });
  }

  it("one address sending many numbers at the same moment opens no more than allowed", async () => {
    const connect = await freshBranchCode();
    // The cap is reached by three other customers
    for (const n of ["21", "22", "23"]) expect((await connect(n, freshIp())).statusCode).toBe(201);
    const flooder = freshIp();
    const burst = await Promise.all(
      ["31", "32", "33", "34", "35", "36"].map((n) => connect(n, flooder)),
    );
    // A new address may still open 2 over the cap, however fast it sends
    expect(burst.filter((r) => r.statusCode === 201)).toHaveLength(2);
  });

  it("one IPv6 network counts as one address", async () => {
    const connect = await freshBranchCode();
    for (const [n, ip] of [
      ["41", "2001:db8:1:2::1"],
      ["42", "2001:db8:1:2::2"],
      ["43", "2001:db8:1:2::3"],
    ] as const)
      expect((await connect(n, ip)).statusCode).toBe(201);
    expect((await connect("44", "2001:db8:1:2:ffff::9")).statusCode).toBe(429);
    expect((await connect("45", "2001:db8:1:3::1")).statusCode).toBe(201);
  });

  it("past three times the cap, every new number waits", async () => {
    const connect = await freshBranchCode();
    // 9 customers, one number each (the test cap is 3 a minute, the ceiling 9)
    for (let i = 0; i < 9; i += 1) {
      expect((await connect(String(50 + i), freshIp())).statusCode).toBe(201);
    }
    expect((await connect("70", freshIp())).statusCode).toBe(429);
  });

  it("groups addresses the way limits count them", () => {
    expect(addressGroup("203.0.113.9")).toBe("203.0.113.9");
    expect(addressGroup("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(addressGroup("2001:db8:1:2::1")).toBe("2001:db8:1:2::/64");
    expect(addressGroup("2001:0DB8:0001:0002:aaaa:bbbb:cccc:dddd")).toBe("2001:db8:1:2::/64");
    expect(addressGroup("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(addressGroup("::1")).toBe("0:0:0:0::/64");
  });
});
