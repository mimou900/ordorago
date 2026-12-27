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
import { MISSES_PER_ADDRESS, SCANNED_PER_ADDRESS } from "../src/routes/public.ts";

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
    set: async (settings: object) =>
      expect(
        (await call("PATCH", `/v1/branches/${id}`, { cookie, payload: { settings } })).statusCode,
      ).toBe(200),
    start: (payload?: object) =>
      call("POST", `/v1/public/branches/${counterCode}/scan`, { payload }),
    say: async (scan: string, payload: object) =>
      call("POST", `/v1/public/scans/${scan}`, { payload }),
    look: async (scan: string) => (await call("GET", `/v1/public/scans/${scan}`)).json(),
    info: async () => (await call("GET", `/v1/public/branches/${counterCode}`)).json(),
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

describe("a photo of the code, at home (decision 72)", () => {
  const COUNTER = { lat: 54.68916, lng: 25.2798 };
  const inside = { here: { ...COUNTER, accuracy: 30 } };
  const home = { here: { lat: 54.7, lng: 25.2798, accuracy: 20 } };

  it("a number the counter never added puts nothing on the staff's list", async () => {
    const c = await counter();
    await c.set({ guard: "added" });
    const res = await c.connect({ number: "77" });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("not_added");
    expect(await c.orders()).toEqual([]);
    // Added: typing it works as always
    await c.add("77");
    expect((await c.connect({ number: "77" })).statusCode).toBe(200);
  });

  it("typed before it was added: it opens by itself, and only that number", async () => {
    const c = await counter();
    await c.set({ guard: "added" });
    const { scan } = (await c.start()).json();
    expect((await c.say(scan, { action: "type", number: "35" })).json()).toEqual({
      state: "early",
    });
    await c.add("34");
    expect(await c.look(scan)).toEqual({ state: "early" });
    await c.add("35");
    expect(await c.look(scan)).toMatchObject({ state: "following", order: { number: "035" } });
    expect(await c.seen()).toEqual({ "034": "waiting", "035": "confirmed" });
    // One scan, one order
    await c.say(scan, { action: "type", number: "34" });
    expect(await c.look(scan)).toMatchObject({ state: "following", order: { number: "035" } });
    expect((await c.seen())["034"]).toBe("waiting");
  });

  it("a number that can't exist is refused in a scan too", async () => {
    const c = await counter();
    const { scan } = (await c.start()).json();
    const res = await c.say(scan, { action: "type", number: "A9999" });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("number_out_of_format");
    expect((await c.say("x".repeat(22), { action: "type", number: "34" })).statusCode).toBe(410);
  });

  it("restaurants where customers type keep working the same", async () => {
    const c = await counter();
    expect((await c.connect({ number: "12" })).statusCode).toBe(201);
    const { scan } = (await c.start()).json();
    expect((await c.say(scan, { action: "type", number: "13" })).json()).toMatchObject({
      state: "following",
      order: { number: "013" },
    });
    expect(Object.keys(await c.seen()).sort()).toEqual(["012", "013"]);
  });

  it("numbered tickets are opened by the customer, with or without the rule", async () => {
    const c = await counter();
    await c.set({ guard: "added", counter: "tickets" });
    expect((await c.connect({ number: "12" })).statusCode).toBe(201);
  });

  it("only inside: at home the code, typing and old links open nothing", async () => {
    const c = await counter();
    await c.set({ place: COUNTER });
    await c.add("34");
    expect(await c.info()).toMatchObject({ near: true });
    for (const [res, code] of [
      [await c.start(), "place_needed"],
      [await c.start({}), "place_needed"],
      [await c.start(home), "too_far"],
      [await c.start({ here: { ...home.here, accuracy: 1e9 } }), "too_far"],
      [await c.connect({ number: "34" }), "place_needed"],
      [await c.connect({ number: "99" }), "place_needed"],
    ] as const) {
      expect([res.statusCode, res.json().code]).toEqual([403, code]);
    }
    expect(await c.seen()).toEqual({ "034": "waiting" });
    const ok = (await c.start(inside)).json();
    expect(ok).toMatchObject({ state: "order", number: "034" });
    // Where the restaurant or the phone is, is in no answer
    expect(JSON.stringify([ok, await c.info()])).not.toContain("54.6");
  });

  it("inside, typing works through the scan", async () => {
    const c = await counter();
    await c.set({ place: COUNTER, guard: "added" });
    await c.add("34");
    await c.add("35");
    const { scan } = (await c.start(inside)).json();
    expect((await c.say(scan, { action: "type", number: "34" })).json()).toMatchObject({
      state: "following",
      order: { number: "034" },
    });
  });

  it("many numbers at once into one scan open one order, and a failure gives it back", async () => {
    const c = await counter();
    const { scan } = (await c.start()).json();
    // Out of format: nothing opened, the scan still works
    await c.say(scan, { action: "type", number: "A1" });
    await Promise.all(
      Array.from({ length: 8 }, (_, i) => c.say(scan, { action: "type", number: String(i + 1) })),
    );
    expect(await c.orders()).toHaveLength(1);
    expect(await c.look(scan)).toMatchObject({ state: "following" });
  });

  it("one scan takes one added order, however many numbers it sends at once", async () => {
    const c = await counter();
    await c.set({ guard: "added" });
    // Another phone has the newest: this scan can only type
    const { scan } = (await c.start()).json();
    for (const n of ["1", "2", "3", "4"]) await c.add(n);
    await Promise.all(["1", "2", "3", "4"].map((n) => c.say(scan, { action: "type", number: n })));
    const seen = Object.values(await c.seen());
    expect(seen.filter((s) => s === "confirmed")).toHaveLength(1);
  });

  it("the half hour is counted from the scan: typing at home never makes it longer", async () => {
    const c = await counter();
    await c.set({ guard: "added", place: COUNTER });
    const { scan } = (await c.start(inside)).json();
    const real = Date.now;
    try {
      Date.now = () => real() + 29 * 60_000;
      expect((await c.say(scan, { action: "type", number: "35" })).statusCode).toBe(200);
      Date.now = () => real() + 31 * 60_000;
      expect((await c.say(scan, { action: "type", number: "35" })).statusCode).toBe(410);
    } finally {
      Date.now = real;
    }
  });

  it("scanned before the owner asked for the place: asked now", async () => {
    const c = await counter();
    const { scan } = (await c.start()).json();
    await c.set({ place: COUNTER });
    for (const action of ["type", "yes", "pick"]) {
      const res = await c.say(scan, { action, number: "34" });
      expect([res.statusCode, res.json().code]).toEqual([403, "place_needed"]);
    }
  });

  it("trying every number is stopped, and tells nothing after that", async () => {
    const c = await counter();
    await c.set({ guard: "added" });
    await c.add("900");
    const remoteAddress = freshIp();
    const guess = async (number: number) =>
      (
        await ctx.app.inject({
          method: "POST",
          url: `/v1/public/branches/${c.code}/connect`,
          remoteAddress,
          payload: { number: String(number) },
        })
      ).statusCode;
    // The per-minute limit comes first on one route: count what earlier minutes missed
    const seen = new Set<number>();
    for (let n = 1; n <= MISSES_PER_ADDRESS + 5; n += 1) seen.add(await guess(n));
    expect([...seen].sort()).toEqual([409, 429]);
    expect(await guess(900)).toBe(429);
    expect(await c.seen()).toEqual({ "900": "waiting" });
    // Everybody else is served
    expect((await c.connect({ number: "900" })).statusCode).toBe(200);
  });

  it("no location asked: nothing changes, and the page isn't told to ask", async () => {
    const c = await counter();
    expect(await c.info()).not.toHaveProperty("near");
    expect((await c.start()).statusCode).toBe(200);
  });
});

describe("the web page opens it without a question (decision 86)", () => {
  /** A phone's browser: it asks for the direct way. */
  async function browser(c: Awaited<ReturnType<typeof counter>>) {
    const { scan } = (await c.start({ direct: true })).json();
    // Nothing is opened before the phone knows its scan
    const first = { scan, ...(await c.look(scan)) };
    return {
      first,
      look: () => c.look(first.scan),
      say: async (action: string, number: string) =>
        (await c.say(first.scan, { action, number })).json(),
    };
  }
  const following = (number: string) => ({
    state: "following",
    direct: true,
    order: { number, status: "WAITING" },
  });

  it("one order waits for its scan: it is theirs at once, and nobody else's", async () => {
    const c = await counter();
    await c.add("34");
    const phone = await browser(c);
    expect(phone.first).toMatchObject(following("034"));
    expect(await c.seen()).toEqual({ "034": "confirmed" });
    // A lost answer gives the same order again
    expect(await phone.look()).toMatchObject({ ...following("034"), token: phone.first.token });
    expect((await browser(c)).first).toMatchObject({ state: "early" });
  });

  it("the iPhone app and the App Clip don't ask for it: the question, as before", async () => {
    const c = await counter();
    await c.add("34");
    const first = (await c.start()).json();
    expect(first).toEqual({ scan: first.scan, state: "order", number: "034" });
    expect(await c.seen()).toEqual({ "034": "scanned" });
    const mine = (await c.say(first.scan, { action: "yes", number: "034" })).json();
    expect(Object.keys(mine).sort()).toEqual(["order", "state", "token"]);
    await c.add("35");
    await c.add("36");
    const second = (await c.start({})).json();
    expect(second).toMatchObject({ state: "pick", numbers: ["036", "035"] });
    expect((await c.say(second.scan, { action: "pick", number: "35" })).json()).toEqual({
      state: "order",
      number: "035",
    });
  });

  it("several: the tap on their number is the only one", async () => {
    const c = await counter();
    await c.add("34");
    await c.add("35");
    const phone = await browser(c);
    expect(phone.first).toMatchObject({ state: "pick", numbers: ["035", "034"] });
    expect(await phone.say("pick", "034")).toMatchObject(following("034"));
    // One scan never opens a second order
    expect(await phone.say("pick", "035")).toMatchObject(following("034"));
    expect(await c.seen()).toEqual({ "034": "confirmed", "035": "waiting" });
  });

  it("added after the scan: it opens by itself", async () => {
    const c = await counter();
    const phone = await browser(c);
    expect(phone.first).toMatchObject({ state: "early" });
    await c.add("34");
    expect(await phone.look()).toMatchObject(following("034"));
  });

  it("not sure: skipped, open on another phone, or two phones waiting", async () => {
    const skipped = await counter();
    const id = await skipped.add("34");
    await set(id, { skippedAt: new Date() });
    expect((await browser(skipped)).first).toMatchObject({ state: "order", number: "034" });

    const open = await counter();
    await open.add("34");
    await open.scan();
    expect((await browser(open)).first).toMatchObject({ state: "order", number: "034" });

    const two = await counter();
    const [a, b] = [await browser(two), await browser(two)];
    await two.add("34");
    expect(await a.look()).toEqual({ state: "order", number: "034" });
    expect(await b.look()).toEqual({ state: "order", number: "034" });
    expect(await b.say("yes", "034")).toMatchObject({ state: "following" });
    expect(await a.look()).toMatchObject({ state: "early" });
  });

  it("not my number: the order waits again under a new token, and its customer gets it", async () => {
    const c = await counter();
    const id = await c.add("34");
    const wrong = await browser(c);
    // Another number changes nothing
    expect(await wrong.say("no", "035")).toMatchObject(following("034"));
    expect(await wrong.say("no", "034")).toEqual({ state: "type" });
    expect(await c.seen()).toEqual({ "034": "waiting" });
    const [row] = await ctx.db.select().from(schema.orders).where(eq(schema.orders.id, id));
    expect(row).toMatchObject({ confirmedAt: null, scannedAt: null });
    expect((await call("GET", `/v1/public/orders/${wrong.first.token}`)).statusCode).toBe(404);
    const right = await browser(c);
    expect(right.first).toMatchObject(following("034"));
    expect(right.first.token).not.toBe(wrong.first.token);
    // Told no once: from now on this phone is asked
    await c.add("35");
    expect(await wrong.look()).toEqual({ state: "pick", numbers: ["035"] });
  });

  it("not my number never takes the order from somebody who typed it", async () => {
    const c = await counter();
    await c.add("34");
    const wrong = await browser(c);
    const typed = (await c.connect({ number: "34" })).json();
    expect(await wrong.say("no", "034")).toEqual({ state: "type" });
    expect(await c.seen()).toEqual({ "034": "confirmed" });
    expect((await call("GET", `/v1/public/orders/${typed.token}`)).statusCode).toBe(200);
  });

  it("not my number once it is ready: it stays, the phone already rings", async () => {
    const c = await counter();
    const id = await c.add("34");
    const phone = await browser(c);
    await set(id, { status: "READY", readyAt: new Date() });
    expect(await phone.say("no", "034")).toMatchObject({
      state: "following",
      token: phone.first.token,
      order: { status: "READY" },
    });
  });

  it("the scan's answer got lost: nothing is opened, the next try finds the order", async () => {
    const c = await counter();
    await c.add("34");
    expect((await c.start({ direct: true })).json()).toMatchObject({ state: "early" });
    expect(await c.seen()).toEqual({ "034": "waiting" });
    // The lost scan may be another customer's: this one is asked
    expect((await browser(c)).first).toMatchObject({ state: "order", number: "034" });
  });

  it("one scan never gets two orders, however many numbers it taps at once", async () => {
    const c = await counter();
    for (const n of ["34", "35", "36"]) await c.add(n);
    const phone = await browser(c);
    await Promise.all(["034", "035", "036"].map((n) => phone.say("pick", n)));
    const seen = Object.values(await c.seen());
    expect(seen.filter((s) => s === "confirmed")).toHaveLength(1);
    expect(await phone.look()).toMatchObject({ state: "following" });
  });

  it("not my number: a code shared before it opens nothing any more", async () => {
    const c = await counter();
    await c.add("34");
    const wrong = await browser(c);
    const { ticket } = (await call("POST", `/v1/public/orders/${wrong.first.token}/share`)).json();
    await wrong.say("no", "034");
    expect((await c.connect({ ticket })).statusCode).toBe(410);
    expect(await c.seen()).toEqual({ "034": "waiting" });
  });

  it("not my number after it was ready once: a friend may follow it, so it stays", async () => {
    const c = await counter();
    const id = await c.add("34");
    const phone = await browser(c);
    await set(id, { readyCycle: 1 });
    await phone.say("no", "034");
    expect(await c.seen()).toEqual({ "034": "confirmed" });
  });

  it("many phones at the very same moment: one gets it", async () => {
    const c = await counter();
    await c.add("34");
    const answers = await Promise.all(Array.from({ length: 6 }, () => browser(c)));
    const got = answers.filter((a) => a.first.state === "following");
    expect(got.length).toBeLessThanOrEqual(1);
    const [row] = (await c.orders()).filter((o) => o.number === "034");
    expect(row?.scan).toBe(got.length ? "confirmed" : "scanned");
  });

  it("one address can't take every order by scanning", async () => {
    const c = await counter();
    const ip = freshIp();
    const states: string[] = [];
    for (let n = 1; n <= SCANNED_PER_ADDRESS + 1; n += 1) {
      await c.add(String(n));
      const { scan } = (await c.start({ direct: true })).json();
      const res = await ctx.app.inject({
        method: "GET",
        url: `/v1/public/scans/${scan}`,
        remoteAddress: ip,
      });
      states.push(res.json().state);
    }
    expect(states.slice(0, -1).every((s) => s === "following")).toBe(true);
    expect(states.at(-1)).toBe("type");
    expect((await c.seen())["011"]).toBe("waiting");
  });

  it("scanned before the owner asked for the place: never opened without it", async () => {
    const c = await counter();
    const phone = await browser(c);
    const place = { lat: 54.68916, lng: 25.2798 };
    await c.set({ place });
    await c.add("34");
    expect(await phone.look()).toEqual({ state: "order", number: "034" });
    const { scan } = (await c.start({ direct: true, here: { ...place, accuracy: 30 } })).json();
    expect(await c.look(scan)).toMatchObject({ state: "order", number: "034" });
  });
});
