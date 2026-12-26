// @vitest-environment node
// The push service worker (public/sw.js), run in a stand-in for the browser's worker scope.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { beforeEach, describe, expect, it, vi } from "vitest";

const SOURCE = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const CODE = "gbd7byn4";
const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";
const API = "https://api.example.test";

type Listener = (event: Record<string, unknown>) => void;

const clock = { now: Date.parse("2026-11-11T12:00:00Z") };

function worker() {
  const listeners = new Map<string, Listener>();
  const store = new Map<string, string>();
  const shown: { title: string; options: Record<string, unknown> }[] = [];
  const closed: string[] = [];
  const fetches: { url: string; method: string }[] = [];
  const opened: string[] = [];
  const focused: string[] = [];
  const clientsOpen: { url: string; focus: () => void }[] = [];
  let pending: Promise<unknown>[] = [];
  let fetchOk = true;

  const caches = {
    open: async () => ({
      put: async (key: string, res: Response) => void store.set(key, await res.text()),
      match: async (key: string) => (store.has(key) ? new Response(store.get(key)) : undefined),
      delete: async (key: string) => store.delete(key),
      keys: async () => [...store.keys()].map((url) => ({ url })),
    }),
  };
  const self = {
    addEventListener: (type: string, fn: Listener) => listeners.set(type, fn),
    skipWaiting: () => undefined,
    location: { origin: "https://ordorago-staging.vercel.app" },
    registration: {
      showNotification: async (title: string, options: Record<string, unknown>) =>
        void shown.push({ title, options }),
      getNotifications: async ({ tag }: { tag: string }) => [
        { close: () => void closed.push(tag) },
      ],
    },
    clients: {
      claim: async () => undefined,
      matchAll: async () => clientsOpen,
      openWindow: async (url: string) => void opened.push(url),
    },
  };
  runInNewContext(SOURCE, {
    self,
    caches,
    Response,
    URL,
    JSON,
    String,
    Date: { now: () => clock.now },
    fetch: async (url: string, init?: { method?: string }) => {
      if (url === "/sw-config.json") return new Response(JSON.stringify({ api: API }));
      fetches.push({ url, method: init?.method ?? "GET" });
      return new Response(null, { status: fetchOk ? 200 : 503 });
    },
  });

  function dispatch(type: string, event: Record<string, unknown>) {
    const fn = listeners.get(type);
    if (!fn) throw new Error(`no ${type} listener`);
    fn({ ...event, waitUntil: (p: Promise<unknown>) => pending.push(p) });
  }
  async function settle() {
    while (pending.length) {
      const now = pending;
      pending = [];
      await Promise.allSettled(now);
    }
  }
  return {
    dispatch,
    settle,
    shown,
    closed,
    fetches,
    opened,
    focused,
    clientsOpen,
    store,
    setFetchOk: (ok: boolean) => (fetchOk = ok),
  };
}

const pushEvent = (message: unknown) => ({ data: { json: () => message } });
const READY = {
  v: 1,
  kind: "ready",
  title: "Your order #021 is ready!",
  body: "Collect it at the counter",
  coming: "I'm coming",
  code: CODE,
};

let w: ReturnType<typeof worker>;
beforeEach(() => {
  w = worker();
});

describe("push: the notification", () => {
  it("READY: title, pickup text, I'm coming button, vibration, stays until handled", async () => {
    w.dispatch("push", pushEvent(READY));
    await w.settle();
    expect(w.shown).toHaveLength(1);
    const { title, options } = w.shown[0] as (typeof w.shown)[0];
    expect(title).toBe("Your order #021 is ready!");
    expect(options).toMatchObject({
      body: "Collect it at the counter",
      tag: `ordorago-${CODE}`,
      renotify: true,
      requireInteraction: true,
      vibrate: [200, 100, 200, 400, 500],
      actions: [{ action: "coming", title: "I'm coming" }],
      data: { code: CODE, kind: "ready" },
    });
  });

  it("a re-alert replaces the same notification and alerts again (same tag, renotify)", async () => {
    w.dispatch("push", pushEvent(READY));
    w.dispatch(
      "push",
      pushEvent({ ...READY, kind: "reminder", title: "Order #021 is waiting for you" }),
    );
    await w.settle();
    expect(w.shown.map((s) => s.options.tag)).toEqual([`ordorago-${CODE}`, `ordorago-${CODE}`]);
    expect(w.shown[1]?.options.renotify).toBe(true);
  });

  it("a correction neither vibrates nor offers I'm coming", async () => {
    w.dispatch(
      "push",
      pushEvent({
        v: 1,
        kind: "correction",
        title: "Order #021 needs a little more time",
        body: "",
        code: CODE,
      }),
    );
    await w.settle();
    expect(w.shown[0]?.options).toMatchObject({
      vibrate: [],
      actions: [],
      requireInteraction: false,
    });
  });

  it("subscribed: a silent confirmation under its own tag", async () => {
    w.dispatch(
      "push",
      pushEvent({
        v: 1,
        kind: "subscribed",
        title: "Alerts are on for order #021",
        body: "We'll alert you here when it's ready.",
        code: CODE,
      }),
    );
    await w.settle();
    expect(w.shown[0]?.options).toMatchObject({
      // Its own tag: it can never take READY's place in the tray
      tag: `ordorago-${CODE}-on`,
      silent: true,
      vibrate: [],
      actions: [],
      requireInteraction: false,
    });
  });

  it("READY clears the confirmation from the tray", async () => {
    w.closed.length = 0;
    w.dispatch("push", pushEvent(READY));
    await w.settle();
    expect(w.closed).toEqual([`ordorago-${CODE}-on`]);
  });

  it("READY is never silent", async () => {
    w.dispatch("push", pushEvent(READY));
    await w.settle();
    expect(w.shown[0]?.options.silent).toBe(false);
  });

  it.each([null, { ...READY, v: 2 }, { ...READY, code: "../evil" }, "not json"])(
    "ignores a malformed push %j",
    async (message) => {
      w.dispatch("push", pushEvent(message));
      await w.settle();
      expect(w.shown).toHaveLength(0);
    },
  );
});

describe("the I'm coming button", () => {
  function follow() {
    w.dispatch("message", { data: { type: "order", code: CODE, token: TOKEN } });
  }
  const click = (action: string) =>
    w.dispatch("notificationclick", {
      action,
      notification: { data: { code: CODE }, close: vi.fn() },
    });

  it("acknowledges the order on the API, without opening the page", async () => {
    follow();
    await w.settle();
    click("coming");
    await w.settle();
    expect(w.fetches).toEqual([
      { url: `${API}/v1/public/orders/${TOKEN}/acknowledge`, method: "POST" },
    ]);
    expect(w.opened).toEqual([]);
  });

  it("if the API can't be reached, opens the page instead", async () => {
    follow();
    await w.settle();
    w.setFetchOk(false);
    click("coming");
    await w.settle();
    expect(w.opened).toEqual([`https://ordorago-staging.vercel.app/r/${CODE}`]);
  });

  it("tapping the notification itself opens the order's page", async () => {
    click("");
    await w.settle();
    expect(w.opened).toEqual([`https://ordorago-staging.vercel.app/r/${CODE}`]);
    expect(w.fetches).toEqual([]);
  });

  it("refuses to store an order with a bad token or code", async () => {
    w.dispatch("message", { data: { type: "order", code: CODE, token: "x" } });
    w.dispatch("message", { data: { type: "order", code: "../x", token: TOKEN } });
    await w.settle();
    expect(w.store.size).toBe(0);
  });

  it("calls only the API the server names, whatever a page says (security review)", async () => {
    w.dispatch("message", {
      data: { type: "order", code: CODE, token: TOKEN, api: "https://evil.example" },
    });
    await w.settle();
    click("coming");
    await w.settle();
    expect(w.fetches.map((f) => f.url)).toEqual([`${API}/v1/public/orders/${TOKEN}/acknowledge`]);
  });

  it("forgets an order after 24 hours, like the page does", async () => {
    follow();
    await w.settle();
    clock.now += 24 * 3600_000 + 1;
    click("coming");
    await w.settle();
    expect(w.fetches).toEqual([]);
    // Can't acknowledge any more: the page opens instead
    expect(w.opened).toEqual([`https://ordorago-staging.vercel.app/r/${CODE}`]);
    expect(w.store.size).toBe(0);
    clock.now -= 24 * 3600_000 + 1;
  });

  const OTHER = "ZyXwVuTsRqPoNmLkJiHgFe";
  it("several orders: one tap answers all of them, and each is forgotten on its own", async () => {
    follow();
    w.dispatch("message", { data: { type: "order", code: CODE, token: OTHER } });
    follow();
    await w.settle();
    click("coming");
    await w.settle();
    expect(w.fetches.map((f) => f.url).sort()).toEqual([
      `${API}/v1/public/orders/${TOKEN}/acknowledge`,
      `${API}/v1/public/orders/${OTHER}/acknowledge`,
    ]);
    w.dispatch("message", { data: { type: "forget", code: CODE, token: TOKEN } });
    await w.settle();
    w.fetches.length = 0;
    click("coming");
    await w.settle();
    expect(w.fetches.map((f) => f.url)).toEqual([`${API}/v1/public/orders/${OTHER}/acknowledge`]);
  });

  it("a day counts from when the order began, and other counters are cleaned up too", async () => {
    const began = clock.now - 20 * 3600_000;
    w.dispatch("message", { data: { type: "order", code: CODE, token: OTHER, at: began } });
    await w.settle();
    expect(w.store.size).toBe(1);
    clock.now += 5 * 3600_000;
    w.dispatch("activate", {});
    await w.settle();
    expect(w.store.size).toBe(0);
    clock.now -= 5 * 3600_000;
  });

  it("still knows an order saved before several were possible", async () => {
    w.store.set(`/__ordorago/order/${CODE}`, JSON.stringify({ token: TOKEN, at: clock.now }));
    click("coming");
    await w.settle();
    expect(w.fetches).toHaveLength(1);
  });

  it("forgets an order when the page says so", async () => {
    follow();
    await w.settle();
    w.dispatch("message", { data: { type: "forget", code: CODE } });
    await w.settle();
    expect(w.store.size).toBe(0);
  });
});
