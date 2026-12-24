// The order QR screen (decision 56): a code for one order on a tablet facing the customer.
// Staff type the number, or ORDORAGO gives the next one; the scan opens the order.
import type { AddressInfo } from "node:net";
import { eq, schema } from "@ordorago/db";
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
import { openSse, type SseClient } from "./sse.ts";

let ctx: TestContext;
let base: string;
let cookie: string;
let orgId: string;
const open: SseClient[] = [];

beforeAll(async () => {
  ctx = await buildTestApp({ live: { heartbeatMs: 150 } });
  await ctx.app.listen({ host: "127.0.0.1", port: 0 });
  base = `http://127.0.0.1:${(ctx.app.server.address() as AddressInfo).port}`;
  cookie = (await signIn(ctx, `owner-${unique()}@example.com`)).cookie;
  orgId = (
    await call("POST", "/v1/organizations", {
      cookie,
      payload: { ...BUSINESS, name: "Kepykla", country: "lt" },
    })
  ).json().id;
  await approveOrg(ctx, orgId);
});
afterAll(async () => {
  for (const client of open) client.close();
  await ctx.close();
});

/** The stored code or screen state behind a key (short-lived.ts), as another moment would leave it. */
const storedKey = (key: string) => eq(schema.shortLived.key, `${ctx.prefix}:${key}`);
async function secondsLeft(key: string) {
  const [row] = await ctx.db.select().from(schema.shortLived).where(storedKey(key));
  return ((row?.expiresAt.getTime() ?? 0) - Date.now()) / 1000;
}
async function rewrite<T>(key: string, change: (value: T) => object) {
  const [row] = await ctx.db.select().from(schema.shortLived).where(storedKey(key));
  await ctx.db
    .update(schema.shortLived)
    .set({ value: change(row?.value as T), version: (row?.version ?? 0) + 1 })
    .where(storedKey(key));
}

const unique = () => Math.random().toString(36).slice(2, 10);

function call(
  method: "GET" | "POST" | "PATCH",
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

async function newDevice(branchId: string, mode: "queue" | "counter" | "order_qr") {
  const res = await call("POST", "/v1/devices", {
    cookie,
    payload: { branchId, name: mode, mode },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json() as { device: { id: string }; key: string };
}

/** Its own location, so tests never see each other's numbers. */
async function location(orderQr: "staff" | "auto", settings: object = {}) {
  const res = await call("POST", `/v1/organizations/${orgId}/branches`, {
    cookie,
    payload: {
      name: "Vilnius",
      slug: `vilnius-${unique()}`,
      timezone: "Europe/Vilnius",
      defaultLocale: "lt",
      pickupText: "Prie prekystalio",
      settings: { languages: ["lt", "en"], orderQr, ...settings },
    },
  });
  expect(res.statusCode, res.body).toBe(201);
  const id = res.json().id as string;
  const queue = await newDevice(id, "queue");
  const screen = await newDevice(id, "order_qr");
  const code = (await call("GET", "/v1/device", { key: screen.key })).json().counterCode as string;
  return {
    id,
    code,
    queue,
    screen,
    show: (number: string) =>
      call("POST", `/v1/branches/${id}/order-qr`, { key: queue.key, payload: { number } }),
    hide: () => call("POST", `/v1/branches/${id}/order-qr/hide`, { key: queue.key }),
    next: (number: string) =>
      call("POST", `/v1/branches/${id}/order-qr/next`, { key: queue.key, payload: { number } }),
    connect: (payload: object) => call("POST", `/v1/public/branches/${code}/connect`, { payload }),
    orders: async () => ctx.db.select().from(schema.orders).where(eq(schema.orders.branchId, id)),
  };
}

interface ScreenState {
  mode: string;
  offer: { number: string; ticket: string } | null;
  scanned: { id: number; number: string } | null;
}
async function stream(path: string, key: string) {
  const client = await openSse(`${base}${path}`, { authorization: `Device ${key}` });
  open.push(client);
  return client;
}
/** Follows the screen until its state satisfies `test`. */
async function screenOf(l: { screen: { key: string } }) {
  const client = await stream("/v1/device/order-qr", l.screen.key);
  return {
    until: async (test: (s: ScreenState) => boolean): Promise<ScreenState> => {
      for (;;) {
        const event = await client.next();
        if (!event) throw new Error("the screen never got there");
        const state = event.data as ScreenState;
        if (test(state)) return state;
      }
    },
  };
}
interface StaffState {
  screen: boolean;
  mode: string;
  number: string | null;
}
/** The staff tablet's next order QR state that satisfies `test`; other events are skipped. */
async function staffUntil(client: SseClient, test: (s: StaffState) => boolean) {
  for (;;) {
    const event = await client.next();
    if (!event) throw new Error("the staff tablet never heard");
    if (event.event === "order-qr" && test(event.data as StaffState)) return event.data;
  }
}
const offering = (number: string) => (s: ScreenState) => s.offer?.number === number;

describe("staff type the number", () => {
  it("shows a code for it, and nothing exists until the customer scans", async () => {
    const l = await location("staff");
    const screen = await screenOf(l);
    expect(await screen.until(() => true)).toEqual({ mode: "staff", offer: null, scanned: null });

    const shown = await l.show("34");
    expect(shown.json()).toEqual({ screen: true, mode: "staff", number: "034" });
    // Staff never get the ticket: only the QR code carries it
    const { offer } = await screen.until(offering("034"));
    expect(offer?.ticket).toMatch(/^[2-9a-hjkmnp-z]{12}$/);
    expect(shown.body).not.toContain(offer?.ticket);
    expect(await l.orders()).toEqual([]);

    const scan = await l.connect({ ticket: offer?.ticket });
    expect(scan.statusCode, scan.body).toBe(201);
    expect(scan.json()).toMatchObject({ order: { number: "034", status: "WAITING" } });
    // The code leaves the screen at once, and the screen can say whose it was
    const after = await screen.until((s) => s.offer === null);
    expect(after.scanned?.number).toBe("034");
    expect(await l.orders()).toHaveLength(1);
  });

  it("a typo is fixed by typing again: only the new number is on screen", async () => {
    const l = await location("staff");
    const screen = await screenOf(l);
    await l.show("43");
    await screen.until(offering("043"));
    await l.show("34");
    await screen.until(offering("034"));
    expect(await l.orders()).toEqual([]);
  });

  it("scanning the same code again joins the order, even once it is collected", async () => {
    const l = await location("staff");
    const screen = await screenOf(l);
    await l.show("34");
    const { offer } = await screen.until(offering("034"));
    const first = (await l.connect({ ticket: offer?.ticket })).json();
    const second = await l.connect({ ticket: offer?.ticket });
    expect(second.statusCode).toBe(200);
    expect(second.json().token).toBe(first.token);

    await ctx.db
      .update(schema.orders)
      .set({ status: "COLLECTED", collectedAt: new Date(), closedAt: new Date() })
      .where(eq(schema.orders.publicToken, first.token));
    const late = await l.connect({ ticket: offer?.ticket });
    expect(late.json()).toMatchObject({ token: first.token, order: { status: "COLLECTED" } });
    expect(await l.orders()).toHaveLength(1);
  });

  it("two phones scanning at the same moment share one order", async () => {
    const l = await location("staff");
    const screen = await screenOf(l);
    await l.show("34");
    const { offer } = await screen.until(offering("034"));
    const scans = await Promise.all([1, 2, 3].map(() => l.connect({ ticket: offer?.ticket })));
    expect(new Set(scans.map((s) => s.json().token)).size).toBe(1);
    expect(await l.orders()).toHaveLength(1);
  });

  it("joins the order when someone already typed that number", async () => {
    const l = await location("staff");
    const typed = (await l.connect({ number: "34" })).json();
    const screen = await screenOf(l);
    await l.show("34");
    const { offer } = await screen.until(offering("034"));
    expect((await l.connect({ ticket: offer?.ticket })).json().token).toBe(typed.token);
  });

  it("typing the number instead of scanning takes the code away too", async () => {
    const l = await location("staff");
    const screen = await screenOf(l);
    await l.show("34");
    await screen.until(offering("034"));
    // Another customer's number changes nothing on screen
    await l.connect({ number: "12" });
    await l.connect({ number: "34" });
    const after = await screen.until((s) => s.offer === null);
    expect(after.scanned?.number).toBe("034");
  });

  it("a hidden code stops working; a replaced one still opens its order", async () => {
    const l = await location("staff");
    const screen = await screenOf(l);
    await l.show("43");
    const hidden = (await screen.until(offering("043"))).offer?.ticket;
    await l.hide();
    expect((await l.connect({ ticket: hidden })).statusCode).toBe(410);
    await l.show("34");
    const slow = (await screen.until(offering("034"))).offer?.ticket;
    await l.show("35");
    await screen.until(offering("035"));
    expect((await l.connect({ ticket: slow })).json()).toMatchObject({ order: { number: "034" } });
    // The scan is confirmed, and the next customer's code stays
    const after = await screen.until((s) => s.scanned !== null);
    expect(after).toMatchObject({ offer: { number: "035" }, scanned: { number: "034" } });
  });

  it("a used code lives 3 more minutes, not 15", async () => {
    const l = await location("staff");
    const screen = await screenOf(l);
    await l.show("34");
    const ticket = (await screen.until(offering("034"))).offer?.ticket;
    await l.connect({ ticket });
    const left = await secondsLeft(`order-qr-ticket:${ticket}`);
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThanOrEqual(180);
  });

  it("hides the code, and refuses numbers outside the format", async () => {
    const l = await location("staff");
    const screen = await screenOf(l);
    await l.show("34");
    await screen.until(offering("034"));
    expect((await l.hide()).json().number).toBeNull();
    await screen.until((s) => s.offer === null);
    const wrong = await l.show("1000");
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().code).toBe("number_out_of_format");
    expect((await l.next("034")).statusCode).toBe(409);
  });

  it("an old code leaves the screen by itself", async () => {
    const l = await location("staff");
    const screen = await screenOf(l);
    await l.show("34");
    await screen.until(offering("034"));
    await rewrite(`order-qr:${l.id}`, (state: { offer: { at: number } }) => ({
      ...state,
      offer: { ...state.offer, at: state.offer.at - 3 * 60_000 },
    }));
    const after = await screen.until((s) => s.offer === null);
    expect(after.scanned).toBeNull();
  });
});

describe("ORDORAGO gives the number", () => {
  it("always has the next one on screen, and moves on after a scan", async () => {
    const l = await location("auto");
    const screen = await screenOf(l);
    const first = await screen.until((s) => s.offer !== null);
    expect(first.offer?.number).toBe("001");
    await l.connect({ ticket: first.offer?.ticket });
    // The screen's own refresh may show the next number a moment before the scan is confirmed
    const second = await screen.until((s) => offering("002")(s) && s.scanned?.number === "001");
    // Even when the count moved on before the scan arrived, the customer sees it worked
    await l.next("002");
    await screen.until(offering("003"));
    await l.connect({ ticket: second.offer?.ticket });
    const late = await screen.until((s) => s.scanned?.number === "002");
    expect(late.offer?.number).toBe("003");
    expect((await l.show("34")).statusCode).toBe(409);
  });

  it("Next number skips one, even when two tablets tap at once", async () => {
    const l = await location("auto");
    const screen = await screenOf(l);
    await screen.until(offering("001"));
    await Promise.all([l.next("001"), l.next("001")]);
    await screen.until(offering("002"));
    expect((await l.next("001")).json().number).toBe("002");
    expect(await l.orders()).toEqual([]);
  });

  it("never offers a number a customer has just typed", async () => {
    const l = await location("auto");
    const screen = await screenOf(l);
    await screen.until(offering("001"));
    await l.connect({ number: "1" });
    await screen.until(offering("002"));
  });

  it("carries on from today's newest order when Redis lost the count", async () => {
    const l = await location("auto");
    await l.connect({ number: "57" });
    const screen = await screenOf(l);
    await screen.until(offering("058"));
  });

  it("shows nothing when every number is open", async () => {
    const l = await location("auto", { numberFormat: { kind: "range", min: 1, max: 2 } });
    const screen = await screenOf(l);
    const one = await screen.until((s) => s.offer !== null);
    await l.connect({ ticket: one.offer?.ticket });
    const two = await screen.until(offering("2"));
    await l.connect({ ticket: two.offer?.ticket });
    await screen.until((s) => s.offer === null);
  });
});

describe("tickets", () => {
  it("unknown, malformed, foreign and out-of-date ones all answer the same", async () => {
    const l = await location("staff");
    const other = await location("staff");
    const screen = await screenOf(l);
    await l.show("34");
    const { offer } = await screen.until(offering("034"));
    const ticket = offer?.ticket ?? "";
    for (const res of [
      await l.connect({ ticket: "2".repeat(12) }),
      await l.connect({ ticket: "../../x" }),
      await l.connect({ ticket: "" }),
      await other.connect({ ticket }),
    ]) {
      expect(res.statusCode).toBe(410);
      expect(res.json().code).toBe("ticket_expired");
    }
    expect(await secondsLeft(`order-qr-ticket:${ticket}`)).toBeGreaterThan(800);
    await rewrite(`order-qr-ticket:${ticket}`, (record: object) => ({
      ...record,
      serviceDate: "2020-01-01",
    }));
    expect((await l.connect({ ticket })).statusCode).toBe(410);
    expect(await l.orders()).toEqual([]);
  });

  it("a request names a number or a ticket, never both", async () => {
    const l = await location("staff");
    expect((await l.connect({ number: "34", ticket: "2".repeat(12) })).statusCode).toBe(400);
    expect((await l.connect({})).statusCode).toBe(400);
  });
});

describe("who may do what", () => {
  it("the screen can't act on orders, and other devices can't read its codes", async () => {
    const l = await location("staff");
    const counter = await newDevice(l.id, "counter");
    const denied = [
      await call("GET", `/v1/branches/${l.id}/orders`, { key: l.screen.key }),
      await call("POST", `/v1/branches/${l.id}/order-qr`, {
        key: l.screen.key,
        payload: { number: "1" },
      }),
      await call("GET", "/v1/device/counter", { key: l.screen.key }),
      await call("GET", "/v1/device/order-qr", { key: l.queue.key }),
      await call("GET", "/v1/device/order-qr", { key: counter.key }),
    ];
    for (const res of denied) expect(res.statusCode).toBe(403);
    expect((await call("GET", "/v1/device/order-qr")).statusCode).toBe(401);
    const other = await location("staff");
    const foreign = await call("POST", `/v1/branches/${other.id}/order-qr`, {
      key: l.queue.key,
      payload: { number: "1" },
    });
    expect(foreign.statusCode).toBe(404);
  });

  it("staff tablets hear when the screen comes, changes and goes", async () => {
    const l = await location("staff");
    const staff = await stream(`/v1/branches/${l.id}/stream`, l.queue.key);
    expect(await staffUntil(staff, () => true)).toEqual({
      screen: true,
      mode: "staff",
      number: null,
    });
    await l.show("34");
    await staffUntil(staff, (s) => s.number === "034");
    // The typed code doesn't outlive the change of mode
    await call("PATCH", `/v1/branches/${l.id}`, {
      cookie,
      payload: { settings: { orderQr: "auto" } },
    });
    await staffUntil(staff, (s) => s.mode === "auto" && s.number === "035");
    await call("POST", `/v1/devices/${l.screen.device.id}/revoke`, { cookie });
    await staffUntil(staff, (s) => !s.screen);
    expect((await l.next("035")).statusCode).toBe(409);
  });

  it("a restaurant that isn't approved shows no codes", async () => {
    const l = await location("staff");
    await ctx.db
      .update(schema.organizations)
      .set({ reviewStatus: "pending" })
      .where(eq(schema.organizations.id, orgId));
    try {
      expect((await call("GET", "/v1/device/order-qr", { key: l.screen.key })).statusCode).toBe(
        403,
      );
    } finally {
      await approveOrg(ctx, orgId);
    }
  });
});
