// Scan first (decision 91), played like docs/design/scan-first.html: the phone shows a number,
// the counter accepts it, and only then is there an order.
import { eq, schema, sql } from "@ordorago/db";
import { arrivalRoom } from "@ordorago/shared/arrivals";
import type { AddressInfo } from "node:net";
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
import { openSse } from "./sse.ts";

let ctx: TestContext;
let cookie: string;
let orgId: string;
let base: string;
const unique = () => Math.random().toString(36).slice(2, 10);

beforeAll(async () => {
  ctx = await buildTestApp();
  cookie = (await signIn(ctx, `owner-${unique()}@example.com`)).cookie;
  orgId = (
    await call("POST", "/v1/organizations", {
      cookie,
      payload: { ...BUSINESS, name: "Kebab House", country: "lt" },
    })
  ).json().id;
  await approveOrg(ctx, orgId);
  await ctx.app.listen({ port: 0, host: "127.0.0.1" });
  base = `http://127.0.0.1:${(ctx.app.server.address() as AddressInfo).port}`;
});
afterAll(() => ctx.close());

function call(
  method: "GET" | "POST" | "PATCH",
  url: string,
  options: { cookie?: string; key?: string; payload?: unknown; ip?: string } = {},
) {
  return ctx.app.inject({
    method,
    url,
    remoteAddress: options.ip ?? freshIp(),
    headers: {
      origin: WEB_URL,
      ...(options.cookie ? { cookie: options.cookie } : {}),
      ...(options.key ? { authorization: `Device ${options.key}` } : {}),
    },
    ...(options.payload === undefined ? {} : { payload: options.payload as object }),
  });
}

/** A location where customers scan first; `receipts`: the till prints its own numbers. */
async function counter(receipts = false) {
  const settings = {
    languages: ["lt"],
    counter: "first",
    orderQr: receipts ? "staff" : "auto",
  };
  const { id } = (
    await call("POST", `/v1/organizations/${orgId}/branches`, {
      cookie,
      payload: {
        name: "Vilnius",
        slug: `vilnius-${unique()}`,
        timezone: "Europe/Vilnius",
        defaultLocale: "lt",
        pickupText: "Prie prekystalio",
        settings,
      },
    })
  ).json() as { id: string };
  const { key } = (
    await call("POST", "/v1/devices", {
      cookie,
      payload: { branchId: id, name: "Till", mode: "queue" },
    })
  ).json() as { key: string };
  const { counterCode } = (await call("GET", "/v1/device", { key })).json();
  const waiting = () =>
    ctx.db
      .select()
      .from(schema.arrivals)
      .where(
        sql`${schema.arrivals.branchId} = ${id} and ${schema.arrivals.orderId} is null and ${schema.arrivals.closedAt} is null`,
      )
      .orderBy(schema.arrivals.createdAt);
  return {
    id,
    key,
    waiting,
    scan: async (ip?: string) => {
      const res = await call("POST", `/v1/public/branches/${counterCode}/scan`, {
        payload: { direct: true },
        ...(ip ? { ip } : {}),
      });
      const first = res.json() as { arrival: string; state: string; number: string };
      return {
        status: res.statusCode,
        first,
        look: async () => (await call("GET", `/v1/public/arrivals/${first.arrival}`)).json(),
        touch: () => call("POST", `/v1/public/arrivals/${first.arrival}/rings`),
      };
    },
    oldApp: () => call("POST", `/v1/public/branches/${counterCode}/scan`),
    type: (number: string) =>
      call("POST", `/v1/public/branches/${counterCode}/connect`, { payload: { number } }),
    accept: async (number: string, receipt?: string) => {
      const row = (await waiting()).find((a) => a.number === number);
      return call("POST", `/v1/branches/${id}/arrivals/${row?.id ?? orgId}/accept`, {
        key,
        payload: receipt === undefined ? {} : { number: receipt },
      });
    },
    noPhone: () => call("POST", `/v1/branches/${id}/arrivals`, { key }),
    act: (orderId: string, what: string) =>
      call("POST", `/v1/orders/${orderId}/${what}`, { key, payload: {} }),
    orders: async () =>
      (await call("GET", `/v1/branches/${id}/orders`, { key })).json() as Record<string, unknown>[],
    set: (settings: object) =>
      call("PATCH", `/v1/branches/${id}`, { cookie, payload: { settings } }),
    stream: () => openSse(`${base}/v1/branches/${id}/stream`, { authorization: `Device ${key}` }),
  };
}

describe("scan first", () => {
  it("shows a number at once, and is no order until the counter accepts it", async () => {
    const c = await counter();
    const anna = await c.scan();
    const ben = await c.scan();
    expect(anna.first).toMatchObject({ state: "show", number: "001" });
    expect(ben.first).toMatchObject({ state: "show", number: "002" });
    expect(await c.orders()).toEqual([]);
    expect(await anna.look()).toEqual({ state: "show", number: "001" });

    // The second one orders first
    const accepted = await c.accept("002");
    expect(accepted.statusCode).toBe(201);
    expect(accepted.json()).toMatchObject({ number: "002", status: "WAITING", scan: "confirmed" });
    expect(accepted.body).not.toContain("oken");
    expect(await ben.look()).toMatchObject({
      state: "following",
      token: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/),
      order: { number: "002", status: "WAITING" },
    });
    expect(await anna.look()).toMatchObject({ state: "show" });
  });

  it("gives every phone its own number, also at the same moment", async () => {
    const c = await counter();
    const numbers = await Promise.all(Array.from({ length: 20 }, () => c.scan()));
    expect(new Set(numbers.map((n) => n.first.number)).size).toBe(20);
  });

  it("two taps on the same number are one order", async () => {
    const c = await counter();
    await c.scan();
    const [row] = await c.waiting();
    const url = `/v1/branches/${c.id}/arrivals/${row?.id}/accept`;
    const taps = await Promise.all([1, 2].map(() => call("POST", url, { key: c.key })));
    expect(taps.map((t) => t.statusCode).sort()).toEqual([200, 201]);
    expect(await c.orders()).toHaveLength(1);
  });

  it("undo puts the phone back at the counter with its number; not once it was called", async () => {
    const c = await counter();
    const anna = await c.scan();
    const { id } = (await c.accept("001")).json();
    expect((await c.act(id, "unaccept")).json()).toMatchObject({ status: "CANCELLED" });
    expect(await anna.look()).toEqual({ state: "show", number: "001" });
    expect(await c.orders()).toEqual([]);

    const again = (await c.accept("001")).json();
    expect(await anna.look()).toMatchObject({ state: "following", order: { status: "WAITING" } });
    await c.act(again.id, "ready");
    expect((await c.act(again.id, "unaccept")).json()).toMatchObject({ code: "undo_window_over" });
  });

  it("undo is for a slip, not for later", async () => {
    const c = await counter();
    await c.scan();
    const { id } = (await c.accept("001")).json();
    await ctx.db
      .update(schema.arrivals)
      .set({ acceptedAt: sql`now() - interval '1 minute'` })
      .where(eq(schema.arrivals.orderId, id));
    expect((await c.act(id, "unaccept")).statusCode).toBe(409);
    expect(await c.orders()).toHaveLength(1);
  });

  it("the till's own number replaces the one on the phone", async () => {
    const c = await counter(true);
    const anna = await c.scan();
    expect(anna.first.number).toBe("K1");
    expect((await c.accept("K1")).json()).toMatchObject({ code: "number_out_of_format" });
    expect((await c.accept("K1", "88")).statusCode).toBe(201);
    expect(await anna.look()).toMatchObject({ state: "following", order: { number: "088" } });

    // The same receipt number again is a slip: nobody ends up on another customer's order
    const ben = await c.scan();
    expect((await c.accept("K2", "88")).json()).toMatchObject({ code: "number_taken" });
    expect(await ben.look()).toEqual({ state: "show", number: "K2" });
    expect((await c.noPhone()).json()).toMatchObject({ code: "not_scan_first" });
  });

  it("a customer without a phone gets the next number, for staff to call", async () => {
    const c = await counter();
    await c.scan();
    const res = await c.noPhone();
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ number: "002", scan: "skipped" });
    expect((await c.scan()).first.number).toBe("003");
    // Undone: nobody waits with that number
    await c.act(res.json().id, "unaccept");
    expect((await c.waiting()).map((a) => a.number)).toEqual(["001", "003"]);
  });

  it("says which phones stay silent until somebody touches them", async () => {
    const c = await counter();
    const anna = await c.scan();
    await c.accept("001");
    expect(await c.orders()).toMatchObject([{ number: "001", silent: true }]);
    expect((await anna.touch()).statusCode).toBe(204);
    expect((await c.orders())[0]).not.toHaveProperty("silent");
  });

  it("a phone with web alerts rings without a touch; the iPhone app's prove no sound", async () => {
    const c = await counter();
    await c.scan();
    const { id } = (await c.accept("001")).json() as { id: string };
    const alerts = (channel: "appclip" | "webpush", verifiedAt: Date | null) =>
      ctx.db
        .insert(schema.subscriptions)
        .values({ orderId: id, channel, endpointEncrypted: channel, locale: "lt", verifiedAt });
    await alerts("appclip", new Date());
    expect((await c.orders())[0]).toMatchObject({ silent: true });
    const [web] = await alerts("webpush", null).returning();
    expect((await c.orders())[0]).toMatchObject({ silent: true });
    await ctx.db
      .update(schema.subscriptions)
      .set({ verifiedAt: sql`now()` })
      .where(eq(schema.subscriptions.id, web?.id ?? ""));
    expect((await c.orders())[0]).not.toHaveProperty("silent");
  });

  it("a phone that left makes room, and may come back while its number is free", async () => {
    const c = await counter();
    const anna = await c.scan();
    const away = () =>
      ctx.db
        .update(schema.arrivals)
        .set({ seenAt: sql`now() - interval '11 minutes'` })
        .where(eq(schema.arrivals.branchId, c.id));
    await away();
    expect(await anna.look()).toEqual({ state: "show", number: "001" });
    await away();
    await c.scan();
    expect(await anna.look()).toMatchObject({ code: "scan_expired" });
    expect((await c.waiting()).map((a) => a.number)).toEqual(["002"]);
  });

  it("only the counter makes orders: typing one opens nothing", async () => {
    const c = await counter();
    await c.scan();
    expect((await c.type("1")).json()).toMatchObject({ code: "not_added" });
    expect(await c.orders()).toEqual([]);
  });

  it("the iPhone app shows its number, and follows its order once the counter accepts", async () => {
    const c = await counter();
    await c.scan();
    const start = await c.oldApp();
    expect(start.json()).toEqual({
      scan: expect.stringMatching(/^[2-9a-z]{12}$/),
      state: "order",
      number: "002",
    });
    const { scan } = start.json() as { scan: string };
    const ask = async () => (await call("GET", `/v1/public/scans/${scan}`)).json();
    const tap = (action: string, number = "002") =>
      call("POST", `/v1/public/scans/${scan}`, { payload: { action, number } });
    // Still at the counter, whatever they tap: "002 is mine", "Not my number", another number
    expect(await ask()).toEqual({ state: "order", number: "002" });
    for (const action of ["no", "pick", "type", "yes"]) {
      expect((await tap(action, action === "type" ? "001" : "002")).json()).toEqual({
        state: "order",
        number: "002",
      });
    }
    expect(await c.orders()).toEqual([]);
    expect((await c.waiting()).map((w) => w.number)).toEqual(["001", "002"]);

    await c.accept("002");
    const open = (await ask()) as { token: string };
    expect(open).toMatchObject({
      state: "following",
      token: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/),
      order: { number: "002", status: "WAITING" },
    });
    expect((await call("GET", `/v1/public/orders/${open.token}`)).statusCode).toBe(200);
    // A tap in the app proves no sound: staff call the number
    expect((await c.orders())[0]).toMatchObject({ silent: true });
  });

  it("undo with the iPhone app: its number goes, as it scans again", async () => {
    const c = await counter();
    const { scan } = (await c.oldApp()).json() as { scan: string };
    const { id } = (await c.accept("001")).json() as { id: string };
    expect((await c.act(id, "unaccept")).json()).toMatchObject({ status: "CANCELLED" });
    expect(await c.waiting()).toEqual([]);
    expect((await call("GET", `/v1/public/scans/${scan}`)).statusCode).toBe(410);
    expect((await c.oldApp()).json()).toMatchObject({ state: "order" });
  });

  it("the iPhone app follows the same rules: only inside, and gone when the way changes", async () => {
    const c = await counter();
    const { scan } = (await c.oldApp()).json() as { scan: string };
    await c.set({ counter: "one" });
    expect((await call("GET", `/v1/public/scans/${scan}`)).statusCode).toBe(410);
    await c.set({ counter: "first", place: { lat: 54.68916, lng: 25.2798 } });
    expect((await c.oldApp()).json()).toMatchObject({ code: "place_needed" });
    expect(await c.waiting()).toEqual([]);
  });

  it("an app that was gone too long scans again and gets a new number", async () => {
    const c = await counter();
    const { scan } = (await c.oldApp()).json() as { scan: string };
    await ctx.db
      .update(schema.arrivals)
      .set({ createdAt: sql`now() - interval '31 minutes'` })
      .where(eq(schema.arrivals.branchId, c.id));
    const late = await call("GET", `/v1/public/scans/${scan}`);
    expect([late.statusCode, late.json().code]).toEqual([410, "scan_expired"]);
    expect((await c.oldApp()).json()).toMatchObject({ state: "order" });
  });

  it("the app shows the receipt's number once the counter typed it", async () => {
    const c = await counter(true);
    const { scan, number } = (await c.oldApp()).json() as { scan: string; number: string };
    expect(number).toBe("K1");
    await c.accept("K1", "57");
    expect((await call("GET", `/v1/public/scans/${scan}`)).json()).toMatchObject({
      state: "following",
      order: { number: "057" },
    });
  });

  it("the owner's test page sees who waits, and strangers don't", async () => {
    const c = await counter();
    await c.scan();
    const url = `/v1/branches/${c.id}/arrivals`;
    expect((await call("GET", url, { cookie })).json()).toEqual([
      { id: expect.any(String), number: "001", createdAt: expect.any(String) },
    ]);
    expect((await call("GET", url)).statusCode).toBe(401);
    const other = (await signIn(ctx, `other-${unique()}@example.com`)).cookie;
    expect((await call("GET", url, { cookie: other })).statusCode).toBe(404);
  });

  it("a second accept after an undo is a new order, and its phone must speak up again", async () => {
    const c = await counter();
    const anna = await c.scan();
    await anna.touch();
    const first = (await c.accept("001")).json();
    const { token } = (await anna.look()) as { token: string };
    await c.act(first.id, "unaccept");
    await c.accept("001");
    // Its alerts went with the first order, so staff call out until the page is awake
    expect(await c.orders()).toMatchObject([{ number: "001", silent: true }]);
    const now = (await anna.look()) as { token: string };
    expect(now).toMatchObject({ state: "following", order: { status: "WAITING" } });
    expect(now.token).not.toBe(token);
    await anna.touch();
    expect((await c.orders())[0]).not.toHaveProperty("silent");
  });

  it("one address can't take every number, and staff can always add a customer", async () => {
    const c = await counter();
    await c.set({ numberFormat: { kind: "range", min: 1, max: 10 } });
    const { places, perAddress } = arrivalRoom(10);
    const from = async (ip: string) => {
      const got: string[] = [];
      for (let i = 0; i <= perAddress; i += 1) {
        const res = await c.scan(ip);
        if (res.status === 200) got.push(res.first.number);
        else expect(res.status).toBe(429);
      }
      return got;
    };
    const one = freshIp();
    expect(await from(one)).toHaveLength(perAddress);
    expect((await from(freshIp())).length + perAddress).toBe(places);

    // Places held now, not scans of the day: accepted, there is room for the next one
    const [first] = await c.waiting();
    expect((await c.accept(first?.number ?? "")).statusCode).toBe(201);
    expect((await c.scan(one)).status).toBe(200);

    // More customers without a phone than free numbers: the phones that wait longest make room
    for (let i = 0; i < 3; i += 1) expect((await c.noPhone()).statusCode).toBe(201);
    expect(await c.orders()).toHaveLength(4);
    expect((await c.waiting()).length).toBeLessThan(places);
  });

  it("keeps the address only while the phone waits, and never as it is", async () => {
    const c = await counter();
    const ip = freshIp();
    await c.scan(ip);
    const [row] = await c.waiting();
    expect(row?.address).toMatch(/^[\w-]{43}$/);
    await c.accept("001");
    const [after] = await ctx.db
      .select({ address: schema.arrivals.address })
      .from(schema.arrivals)
      .where(eq(schema.arrivals.branchId, c.id));
    expect(after?.address).toBeNull();
  });

  it("new numbers at the counter: phones with an old one scan again, the same ones keep it", async () => {
    const c = await counter();
    const anna = await c.scan();
    await c.set({ counter: "first" });
    expect(await anna.look()).toMatchObject({ number: "001" });
    await c.set({ numberFormat: { kind: "range", min: 500, max: 599 } });
    expect(await anna.look()).toMatchObject({ code: "scan_expired" });
    expect((await c.scan()).first).toMatchObject({ number: "500" });
  });

  it("another restaurant's tablet can't accept or undo, and made-up keys find nothing", async () => {
    const c = await counter();
    const other = await counter();
    await c.scan();
    const [row] = await c.waiting();
    const url = (branch: string) => `/v1/branches/${branch}/arrivals/${row?.id}/accept`;
    expect((await call("POST", url(c.id), { key: other.key })).statusCode).toBe(404);
    expect((await call("POST", url(other.id), { key: other.key })).statusCode).toBe(409);
    expect((await call("POST", url(c.id))).statusCode).toBe(401);
    const { id } = (await c.accept("001")).json();
    expect((await call("POST", `/v1/orders/${id}/unaccept`, { key: other.key })).statusCode).toBe(
      404,
    );
    for (const key of ["nope", "A".repeat(22)]) {
      expect((await call("GET", `/v1/public/arrivals/${key}`)).statusCode).toBe(410);
    }
  });

  it("a paused restaurant gives no numbers", async () => {
    const c = await counter();
    await ctx.db
      .update(schema.organizations)
      .set({ pausedAt: new Date() })
      .where(eq(schema.organizations.id, orgId));
    const res = await c.scan();
    await ctx.db
      .update(schema.organizations)
      .set({ pausedAt: null })
      .where(eq(schema.organizations.id, orgId));
    expect(res.status).toBe(403);
    expect(res.first).toMatchObject({ code: "restaurant_paused" });
  });

  it("the staff screen hears of phones as they come and go, and never of their keys", async () => {
    const c = await counter();
    const s = await c.stream();
    try {
      expect(await s.next()).toMatchObject({
        event: "arrivals",
        data: { receipts: false, waiting: [] },
      });
      expect(await s.next()).toMatchObject({ event: "queue" });
      const anna = await c.scan();
      const news = await s.next();
      expect(news).toMatchObject({ event: "arrivals", data: { waiting: [{ number: "001" }] } });
      expect(JSON.stringify(news)).not.toContain(anna.first.arrival);
      await c.accept("001");
      expect(await s.next()).toMatchObject({ event: "order", data: { number: "001" } });
      expect(await s.next()).toMatchObject({ event: "arrivals", data: { waiting: [] } });
      // Said once, however often the page repeats it
      expect((await anna.touch()).statusCode).toBe(204);
      expect((await anna.touch()).statusCode).toBe(204);
      const spoke = await s.next();
      expect(spoke).toMatchObject({ event: "order", data: { number: "001" } });
      expect(spoke?.data).not.toHaveProperty("silent");
      const ben = await c.scan();
      expect(await s.next()).toMatchObject({ event: "arrivals", data: { waiting: [{}] } });
      // Nobody would see the phones that still wait: their page scans again by itself
      await c.set({ counter: "one" });
      expect(await s.next()).toEqual({ event: "arrivals", data: null });
      expect(await ben.look()).toMatchObject({ code: "scan_expired" });
    } finally {
      s.close();
    }
  });
});
