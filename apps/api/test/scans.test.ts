// One printed code on the counter (decision 63), played like docs/design/counter-code.html.
import { eq, inArray, schema } from "@ordorago/db";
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
import { SCANNED_PER_ADDRESS } from "../src/routes/public.ts";

let ctx: TestContext;
let cookie: string;
let orgId: string;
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
});
afterAll(() => ctx.close());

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

/** Its own location with one till, so tests never see each other's orders. */
async function counter() {
  const { id } = (
    await call("POST", `/v1/organizations/${orgId}/branches`, {
      cookie,
      payload: {
        name: "Vilnius",
        slug: `vilnius-${unique()}`,
        timezone: "Europe/Vilnius",
        defaultLocale: "lt",
        pickupText: "Prie prekystalio",
        settings: { languages: ["lt"] },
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
  const orders = async () =>
    (await call("GET", `/v1/branches/${id}/orders`, { key })).json() as {
      id: string;
      number: string;
      scan: string;
    }[];
  return {
    key,
    code: counterCode as string,
    orders,
    /** "034: scanned" for each open order. */
    seen: async () => Object.fromEntries((await orders()).map((o) => [o.number, o.scan])),
    add: async (number: string, ...skip: string[]) =>
      (
        await call("POST", `/v1/branches/${id}/orders`, {
          key,
          payload: { number, ...(skip.length ? { skip } : {}) },
        })
      ).json().id as string,
    act: (orderId: string, what: string, payload: object = {}) =>
      call("POST", `/v1/orders/${orderId}/${what}`, { key, payload }),
    connect: (payload: object) =>
      call("POST", `/v1/public/branches/${counterCode}/connect`, { payload }),
    scan: async () => {
      const first = (await call("POST", `/v1/public/branches/${counterCode}/scan`)).json();
      const url = `/v1/public/scans/${first.scan}`;
      let shown: string = first.number ?? "";
      const see = <T extends { number?: string }>(answer: T) => {
        shown = answer.number ?? shown;
        return answer;
      };
      const say = async (payload: object) => see((await call("POST", url, { payload })).json());
      return {
        first,
        look: async () => see((await call("GET", url)).json()),
        yes: (number = shown) => say({ action: "yes", number }),
        no: (number = shown) => say({ action: "no", number }),
        pick: (number: string) => say({ action: "pick", number }),
      };
    },
  };
}
const set = (id: string, values: Partial<typeof schema.orders.$inferInsert>) =>
  ctx.db.update(schema.orders).set(values).where(eq(schema.orders.id, id));

describe("one printed code", () => {
  it("opens the order that waits for its scan; the token comes only with the yes", async () => {
    const c = await counter();
    const id = await c.add("34");
    expect(await c.seen()).toEqual({ "034": "waiting" });
    const phone = await c.scan();
    expect(phone.first).toEqual({ scan: expect.any(String), state: "order", number: "034" });
    expect(await c.seen()).toEqual({ "034": "scanned" });

    const mine = await phone.yes();
    expect(mine).toMatchObject({ state: "following", order: { number: "034", status: "WAITING" } });
    expect(await c.seen()).toEqual({ "034": "confirmed" });
    const [row] = await ctx.db.select().from(schema.orders).where(eq(schema.orders.id, id));
    expect(mine.token).toBe(row?.publicToken);
    expect(row?.confirmedAt).toBeTruthy();
  });

  it("skips 34 for the next customer, and 34 can still find its order", async () => {
    const c = await counter();
    const first = await c.add("34");
    await c.add("35", first);
    expect(await c.seen()).toEqual({ "034": "skipped", "035": "waiting" });
    const late = await c.scan();
    expect(late.first).toMatchObject({ state: "order", number: "035" });
    expect(await late.no()).toEqual({ state: "pick", numbers: ["034"] });
    expect((await c.seen())["035"]).toBe("waiting");
    expect(await late.pick("034")).toEqual({ state: "order", number: "034" });
    await late.yes();
    expect((await c.scan()).first).toMatchObject({ state: "order", number: "035" });
    expect(await c.seen()).toEqual({ "034": "confirmed", "035": "scanned" });
  });

  it("never skips an order that a phone has open", async () => {
    const c = await counter();
    const first = await c.add("34");
    await c.scan();
    await c.add("35", first);
    expect(await c.seen()).toEqual({ "034": "scanned", "035": "waiting" });
  });

  it("too early: the order opens by itself when staff add it", async () => {
    const c = await counter();
    const phone = await c.scan();
    expect(phone.first).toMatchObject({ state: "early" });
    await c.add("34");
    expect(await phone.look()).toEqual({ state: "order", number: "034" });
  });

  it("too late: an old order is never guessed, the number opens it", async () => {
    const c = await counter();
    const id = await c.add("34");
    await set(id, { createdAt: new Date(Date.now() - 5 * 60_000) });
    expect((await c.scan()).first).toMatchObject({ state: "type" });
    expect((await c.connect({ number: "34" })).statusCode).toBe(200);
    expect(await c.seen()).toEqual({ "034": "confirmed" });
  });

  it("two tills: both phones ask, and a taken order leaves the other phone", async () => {
    const c = await counter();
    await c.add("34");
    await c.add("35");
    const [a, b] = [await c.scan(), await c.scan()];
    expect(a.first).toMatchObject({ state: "pick", numbers: ["035", "034"] });
    expect(await a.pick("034")).toMatchObject({ number: "034" });
    expect(await b.pick("034")).toMatchObject({ number: "034" });
    await a.yes();
    // 34 is confirmed by someone else: this phone gets what is left
    expect(await b.look()).toEqual({ state: "order", number: "035" });
    // Not a number it was offered
    expect(await b.pick("034")).toEqual({ state: "order", number: "035" });
  });

  it("two phones at the very same moment never get two different answers for one order", async () => {
    const c = await counter();
    await c.add("34");
    const phones = await Promise.all([c.scan(), c.scan(), c.scan()]);
    expect(phones.map((p) => p.first.number)).toEqual(["034", "034", "034"]);
    const answers = await Promise.all(phones.map((p) => p.yes()));
    const tokens = answers.flatMap((a) => (a.token ? [a.token] : []));
    expect(new Set(tokens).size).toBe(1);
  });

  it("one phone's no leaves the order with the other phone that has it open", async () => {
    const c = await counter();
    await c.add("34");
    const [a, b] = [await c.scan(), await c.scan()];
    expect(b.first).toMatchObject({ number: "034" });
    await a.no();
    expect(await c.seen()).toEqual({ "034": "scanned" });
    expect(await b.look()).toEqual({ state: "order", number: "034" });
    await b.no();
    expect(await c.seen()).toEqual({ "034": "waiting" });
  });

  it("the cashier's mistake: a cancelled order leaves the phone, the right one opens", async () => {
    const c = await counter();
    const wrong = await c.add("43");
    const phone = await c.scan();
    await set(wrong, { status: "CANCELLED", closedAt: new Date() });
    expect(await phone.look()).toEqual({ state: "early" });
    await c.add("34");
    expect(await phone.look()).toEqual({ state: "order", number: "034" });
  });

  it("ready before they tapped yes: they follow it at once", async () => {
    const c = await counter();
    const id = await c.add("34");
    const phone = await c.scan();
    await set(id, { status: "READY", readyAt: new Date() });
    expect(await phone.look()).toMatchObject({ state: "following", order: { status: "READY" } });
  });

  it("very busy: the code for one order opens exactly that one", async () => {
    const c = await counter();
    await c.add("33");
    const id = await c.add("34");
    const { ticket } = (await c.act(id, "code")).json();
    expect((await c.connect({ ticket })).json()).toMatchObject({ order: { number: "034" } });
    expect(await c.seen()).toEqual({ "033": "waiting", "034": "confirmed" });
  });

  it("a friend gets the same order with a ticket that is not the private token", async () => {
    const c = await counter();
    await c.add("34");
    const phone = await c.scan();
    const { token } = await phone.yes();
    const shared = await call("POST", `/v1/public/orders/${token}/share`);
    expect(shared.body).not.toContain(token);
    const friend = await c.connect({ ticket: shared.json().ticket });
    expect(friend.json().token).toBe(token);
    await ctx.db
      .update(schema.orders)
      .set({ status: "COLLECTED", collectedAt: new Date(), closedAt: new Date() })
      .where(inArray(schema.orders.publicToken, [token]));
    expect((await call("POST", `/v1/public/orders/${token}/share`)).statusCode).toBe(409);
  });

  it("a yes or no to a number that has gone never means the next order", async () => {
    const c = await counter();
    const wrong = await c.add("34");
    const phone = await c.scan();
    await set(wrong, { status: "CANCELLED", closedAt: new Date() });
    await c.add("35");
    expect(await phone.yes("034")).toEqual({ state: "order", number: "035" });
    expect(await phone.no("034")).toEqual({ state: "order", number: "035" });
    expect(await c.seen()).toEqual({ "035": "scanned" });
  });

  it("a yes whose answer got lost gives the same order again", async () => {
    const c = await counter();
    await c.add("34");
    const phone = await c.scan();
    const { token } = await phone.yes();
    await c.add("35");
    expect((await phone.yes("034")).token).toBe(token);
    expect((await phone.no("034")).token).toBe(token);
    expect((await phone.look()).token).toBe(token);
    expect((await c.seen())["035"]).toBe("waiting");
  });

  it("one scan never opens a second order", async () => {
    const c = await counter();
    await c.add("34");
    const phone = await c.scan();
    const { token } = await phone.yes();
    await c.add("35");
    expect((await phone.pick("035")).token).toBe(token);
    expect((await phone.yes("035")).token).toBe(token);
    expect((await c.seen())["035"]).toBe("waiting");
  });

  it("an order somebody said yes to never rings on another phone", async () => {
    const c = await counter();
    const id = await c.add("34");
    const [a, b] = [await c.scan(), await c.scan()];
    await a.yes();
    await set(id, { status: "READY", readyAt: new Date() });
    expect(await b.look()).toEqual({ state: "early" });
    expect(await a.look()).toMatchObject({ state: "following", order: { status: "READY" } });
  });

  it("one address can't take every order: after ten it types the number", async () => {
    const c = await counter();
    const ip = freshIp();
    const post = (url: string, payload?: object) =>
      ctx.app.inject({
        method: "POST",
        url,
        remoteAddress: ip,
        headers: { origin: WEB_URL },
        ...(payload ? { payload } : {}),
      });
    const answers: string[] = [];
    for (let n = 1; n <= SCANNED_PER_ADDRESS + 1; n += 1) {
      await c.add(String(n));
      const { scan, number } = (await post(`/v1/public/branches/${c.code}/scan`)).json();
      const said = await post(`/v1/public/scans/${scan}`, { action: "yes", number });
      answers.push(said.json().state);
    }
    expect(answers.slice(0, -1).every((s) => s === "following")).toBe(true);
    expect(answers.at(-1)).toBe("type");
    // Nor by waiting until the order is ready
    const id = await c.add("50");
    const { scan } = (await post(`/v1/public/branches/${c.code}/scan`)).json();
    await set(id, { status: "READY", readyAt: new Date() });
    const look = await ctx.app.inject({
      method: "GET",
      url: `/v1/public/scans/${scan}`,
      remoteAddress: ip,
    });
    expect(look.json()).toEqual({ state: "type" });
    await c.add("51");
    expect((await c.scan()).first.state).toBe("order");
  });

  it("a forwarded ticket opens nothing once the order is over", async () => {
    const c = await counter();
    const id = await c.add("34");
    const { ticket } = (await c.act(id, "code")).json();
    const closed = (minutesAgo: number) => {
      const at = new Date(Date.now() - minutesAgo * 60_000);
      return set(id, { status: "COLLECTED", collectedAt: at, closedAt: at });
    };
    await closed(1);
    expect((await c.connect({ ticket })).statusCode).toBe(200);
    await closed(3);
    expect((await c.connect({ ticket })).json().code).toBe("ticket_expired");
  });

  it("an unknown or malformed scan says to scan again, and learns nothing", async () => {
    for (const id of ["23456789abcd", "x", "..%2f", "A".repeat(60)]) {
      const res = await call("GET", `/v1/public/scans/${id}`);
      expect(res.statusCode).toBe(410);
      expect(res.json().code).toBe("scan_expired");
    }
  });

  it("only staff of this counter can ask for an order's code", async () => {
    const [mine, other] = [await counter(), await counter()];
    const id = await mine.add("34");
    expect((await other.act(id, "code")).statusCode).toBe(404);
    expect((await call("POST", `/v1/orders/${id}/code`, { payload: {} })).statusCode).toBe(401);
    // Skipping someone else's order does nothing either
    await other.add("35", id);
    expect(await mine.seen()).toEqual({ "034": "waiting" });
  });
});
