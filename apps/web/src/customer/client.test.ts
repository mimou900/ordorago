import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import { readSavedToken, startCustomerPage, type Env, type PageConfig } from "./client";
import type { Messages, OrderView } from "./view";

// ---------------------------------------------------------------- fakes

class FakeEventSource {
  static all: FakeEventSource[] = [];
  readonly url: string;
  readyState = 0;
  closed = false;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readonly listeners = new Map<string, ((e: MessageEvent<string>) => void)[]>();
  constructor(url: string) {
    this.url = url;
    FakeEventSource.all.push(this);
  }
  addEventListener(type: string, fn: (e: MessageEvent<string>) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  close() {
    this.closed = true;
    this.readyState = 2;
  }
  emit(type: string, data: unknown) {
    for (const fn of this.listeners.get(type) ?? []) {
      fn(new MessageEvent(type, { data: JSON.stringify(data) }));
    }
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  fail(readyState: 0 | 2) {
    this.readyState = readyState;
    this.onerror?.();
  }
}
const lastStream = () => FakeEventSource.all.at(-1) as FakeEventSource;

const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";
const API = "https://api.test";

const view = (over: Partial<OrderView> = {}): OrderView => ({
  number: "034",
  status: "WAITING",
  acknowledged: false,
  recalled: false,
  queuePosition: 2,
  cancelReason: null,
  ...over,
});

type Answer = { status: number; body?: unknown } | Promise<{ status: number; body?: unknown }>;
let routes: Map<string, Answer[]>;
let calls: string[];

function answer(key: string, ...answers: Answer[]) {
  routes.set(key, [...(routes.get(key) ?? []), ...answers]);
}

const fakeFetch = vi.fn(async (url: string, init?: RequestInit) => {
  const key = `${init?.method ?? "GET"} ${url.replace(API, "")}`;
  calls.push(key);
  const queue = routes.get(key) ?? [];
  const next = await (queue.shift() ?? { status: 500 });
  if (next instanceof Error) throw next;
  return new Response(next.body === undefined ? null : JSON.stringify(next.body), {
    status: next.status,
  });
});

let store: Map<string, string>;
let now: number;
let chime: { unlock: ReturnType<typeof vi.fn>; play: ReturnType<typeof vi.fn> };
let vibrate: ReturnType<typeof vi.fn<(pattern: number[]) => void>>;

function env(): Env {
  return {
    fetch: fakeFetch as unknown as typeof fetch,
    EventSource: FakeEventSource as unknown as Env["EventSource"],
    storage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => void store.set(k, v),
      removeItem: (k) => void store.delete(k),
    },
    now: () => now,
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (id) => window.clearTimeout(id),
    chime: chime as unknown as Env["chime"],
    vibrate,
    reducedMotion: () => true,
  };
}

const config: PageConfig = {
  apiUrl: API,
  locale: "en",
  branch: {
    code: "demqr234",
    name: "Kepykla",
    logoUrl: null,
    pickupText: "Collect it at the counter",
    numberFormat: { kind: "range", min: 1, max: 999 },
  },
  languages: [{ locale: "en", name: "English", current: true }],
  messages: en.customer as unknown as Messages,
};

let root: HTMLElement;
const text = () => root.textContent ?? "";
const announced = (p: "polite" | "assertive") =>
  document.getElementById(`announce-${p}`)?.textContent ?? "";
/** Lets requests settle and announcements (written 50 ms late on purpose) appear. */
const flush = async () => {
  for (let i = 0; i < 5; i += 1) await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(60);
};
const pages: { stop(): void }[] = [];

function start(saved = false) {
  if (saved) store.set("ordorago:order:demqr234", JSON.stringify({ token: TOKEN, at: now }));
  const page = startCustomerPage(root, config, env());
  pages.push(page);
  return page;
}

async function connected(order = view()) {
  answer("POST /v1/public/branches/demqr234/connect", {
    status: 201,
    body: { token: TOKEN, order },
  });
  const page = start();
  (root.querySelector("#number") as HTMLInputElement).value = "34";
  root
    .querySelector("form")
    ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await flush();
  return page;
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeEventSource.all = [];
  routes = new Map();
  calls = [];
  store = new Map();
  now = Date.parse("2026-11-09T14:05:00Z");
  chime = { unlock: vi.fn(), play: vi.fn() };
  vibrate = vi.fn<(pattern: number[]) => void>();
  document.body.innerHTML = `<div id="announce-assertive" aria-live="assertive"></div><div id="announce-polite" aria-live="polite"></div><main id="app"></main>`;
  root = document.getElementById("app") as HTMLElement;
});
afterEach(() => {
  for (const page of pages.splice(0)) page.stop();
  vi.useRealTimers();
  fakeFetch.mockClear();
});

// ---------------------------------------------------------------- tests

describe("connect", () => {
  it("starts on Connect when this phone follows no order", () => {
    start();
    expect(root.querySelector("form")).not.toBeNull();
    expect(document.title).toBe("Track your order · Kepykla");
  });

  it("connects, saves the order for a day, shows Preparing and opens the live stream", async () => {
    const page = await connected();
    expect(calls).toEqual(["POST /v1/public/branches/demqr234/connect"]);
    expect(page.screen.kind).toBe("order");
    expect(text()).toContain("#034");
    expect(text()).toContain("2 orders before yours");
    expect(JSON.parse(store.get("ordorago:order:demqr234") ?? "{}")).toEqual({
      token: TOKEN,
      at: now,
    });
    expect(lastStream().url).toBe(`${API}/v1/public/orders/${TOKEN}/stream`);
    // The Connect tap is the one that allows sound later
    expect(chime.unlock).toHaveBeenCalled();
    expect(document.title).toBe("Order #034 · Kepykla");
  });

  it("refuses an empty number without asking the server", async () => {
    start();
    root
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flush();
    expect(calls).toEqual([]);
    expect(text()).toContain("Enter the number on your receipt.");
  });

  it.each([
    [400, "isn't one of this restaurant's order numbers"],
    [429, "Too many tries"],
    [503, "We couldn't connect"],
  ])("answers %s with an inline error, keeping what was typed", async (status, message) => {
    answer("POST /v1/public/branches/demqr234/connect", { status, body: { code: "x" } });
    start();
    (root.querySelector("#number") as HTMLInputElement).value = "1250";
    root
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flush();
    expect(text()).toContain(message);
    const input = root.querySelector("#number") as HTMLInputElement;
    expect(input.value).toBe("1250");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(input);
    expect(FakeEventSource.all).toHaveLength(0);
  });
});

describe("live updates", () => {
  it("READY: lime screen, announced at once, the chime and the vibration", async () => {
    await connected();
    lastStream().emit("order", view({ status: "READY", queuePosition: null }));
    await flush();
    expect(root.querySelector(".screen.ready")).not.toBeNull();
    expect(announced("assertive")).toBe("Your order is ready! #034");
    expect(chime.play).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenCalledTimes(1);
  });

  it("muted: READY still shows and vibrates, but plays no sound", async () => {
    await connected();
    (root.querySelector('[data-action="mute"]') as HTMLElement).click();
    expect(store.get("ordorago:muted")).toBe("1");
    expect(root.querySelector('[data-action="mute"]')?.getAttribute("aria-label")).toBe(
      "Sound off. Unmute",
    );
    lastStream().emit("order", view({ status: "READY" }));
    await flush();
    expect(chime.play).not.toHaveBeenCalled();
    expect(vibrate).toHaveBeenCalled();
  });

  it("the queue moving is announced politely", async () => {
    await connected(view({ queuePosition: 3 }));
    lastStream().emit("order", view({ queuePosition: 1 }));
    await flush();
    expect(text()).toContain("You're next");
    expect(announced("polite")).toBe("You're next");
  });

  it("recall: back to Preparing with the message, politely, with no sound", async () => {
    await connected();
    lastStream().emit("order", view({ status: "READY" }));
    await flush();
    chime.play.mockClear();
    lastStream().emit("order", view({ recalled: true, queuePosition: null }));
    await flush();
    expect(text()).toContain("Almost!");
    expect(announced("polite")).toContain("Your order needs a little more time.");
    expect(chime.play).not.toHaveBeenCalled();
  });

  it("I'm coming: the button becomes the confirmation card", async () => {
    await connected();
    lastStream().emit("order", view({ status: "READY" }));
    await flush();
    answer(`POST /v1/public/orders/${TOKEN}/acknowledge`, {
      status: 200,
      body: view({ status: "READY", acknowledged: true }),
    });
    (root.querySelector('[data-action="coming"]') as HTMLElement).click();
    await flush();
    expect(text()).toContain("You're on your way!");
    expect(root.querySelector('[data-action="coming"]')).toBeNull();
  });

  it("I'm coming that fails says so and lets the customer tap again", async () => {
    await connected();
    lastStream().emit("order", view({ status: "READY" }));
    await flush();
    answer(`POST /v1/public/orders/${TOKEN}/acknowledge`, { status: 500 });
    (root.querySelector('[data-action="coming"]') as HTMLElement).click();
    await flush();
    expect(text()).toContain("That didn't go through. Tap again.");
    expect((root.querySelector('[data-action="coming"]') as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it("cancelled: announced at once, the reason shown, and the stream closed", async () => {
    await connected();
    const source = lastStream();
    source.emit(
      "order",
      view({ status: "CANCELLED", queuePosition: null, cancelReason: "kitchen_closed" }),
    );
    await flush();
    expect(announced("assertive")).toBe("Order #034 was cancelled");
    expect(text()).toContain("The kitchen has closed");
    expect(source.closed).toBe(true);
  });

  it("the server's end event closes the stream", async () => {
    await connected();
    const source = lastStream();
    source.emit("order", view({ status: "COLLECTED" }));
    source.emit("end", {});
    await flush();
    expect(text()).toContain("Enjoy your meal!");
    expect(source.closed).toBe(true);
  });

  it("a stream refused for good (204: finished order) shows the final state from the server", async () => {
    await connected();
    answer(`GET /v1/public/orders/${TOKEN}`, { status: 200, body: view({ status: "EXPIRED" }) });
    lastStream().fail(2);
    await flush();
    expect(text()).toContain("is no longer tracked");
  });
});

describe("rule 9: recovery after the phone wakes up", () => {
  function wake() {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  }

  it("refetches the status first, then reconnects the stream", async () => {
    await connected();
    const before = lastStream();
    let resolveStatus!: (a: { status: number; body?: unknown }) => void;
    answer(`GET /v1/public/orders/${TOKEN}`, new Promise((r) => (resolveStatus = r)));
    wake();
    await flush();
    // The old stream is closed and no new one is opened before the status answers
    expect(before.closed).toBe(true);
    expect(FakeEventSource.all).toHaveLength(1);
    resolveStatus({ status: 200, body: view({ status: "READY" }) });
    await flush();
    expect(calls.at(-1)).toBe(`GET /v1/public/orders/${TOKEN}`);
    expect(FakeEventSource.all).toHaveLength(2);
    // READY happened while the phone was locked: the page shows it
    expect(root.querySelector(".screen.ready")).not.toBeNull();
  });

  it("shows Reconnecting… with the real time of the last update only after 2 seconds", async () => {
    const page = await connected();
    answer(`GET /v1/public/orders/${TOKEN}`, new Promise(() => undefined));
    wake();
    await vi.advanceTimersByTimeAsync(1_900);
    expect(page.reconnecting).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(page.reconnecting).toBe(true);
    expect(text()).toContain("Reconnecting…");
    expect(text()).toMatch(/Last update at \d\d:\d\d( [AP]M)?\. Your order is still tracked\./);
  });

  it("the banner goes away when the stream reconnects", async () => {
    const page = await connected();
    lastStream().fail(0);
    await vi.advanceTimersByTimeAsync(2_100);
    expect(page.reconnecting).toBe(true);
    lastStream().open();
    await flush();
    expect(page.reconnecting).toBe(false);
    expect(text()).not.toContain("Reconnecting…");
  });

  it("a short drop never shows the banner", async () => {
    const page = await connected();
    lastStream().fail(0);
    await vi.advanceTimersByTimeAsync(1_000);
    lastStream().open();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(page.reconnecting).toBe(false);
  });
});

describe("resuming on this phone", () => {
  it("shows Loading, then the order, then listens live", async () => {
    answer(`GET /v1/public/orders/${TOKEN}`, { status: 200, body: view({ status: "READY" }) });
    const page = start(true);
    expect(text()).toContain("Loading your order…");
    await flush();
    expect(page.screen.kind).toBe("order");
    expect(root.querySelector(".screen.ready")).not.toBeNull();
    // Already READY when the page opened: announced, but no chime without a tap first
    expect(announced("assertive")).toContain("Your order is ready!");
    expect(chime.play).not.toHaveBeenCalled();
    expect(FakeEventSource.all).toHaveLength(1);
  });

  it("an order the server no longer knows sends the customer back to Connect", async () => {
    answer(`GET /v1/public/orders/${TOKEN}`, { status: 404, body: { code: "not_found" } });
    start(true);
    await flush();
    expect(root.querySelector("form")).not.toBeNull();
    expect(store.has("ordorago:order:demqr234")).toBe(false);
  });

  it.each([
    ["older than a day", JSON.stringify({ token: TOKEN, at: Date.parse("2026-11-08T13:00:00Z") })],
    ["not a token", JSON.stringify({ token: "../../x", at: Date.parse("2026-11-09T14:00:00Z") })],
    ["not JSON", "{oops"],
  ])("ignores a saved order that is %s", (_what, raw) => {
    store.set("ordorago:order:demqr234", raw);
    expect(readSavedToken({ storage: env().storage, now: () => now }, "demqr234")).toBeNull();
  });

  it("Change number forgets the order and goes back to Connect", async () => {
    await connected();
    const source = lastStream();
    (root.querySelector('[data-action="change"]') as HTMLElement).click();
    expect(root.querySelector("form")).not.toBeNull();
    expect(store.has("ordorago:order:demqr234")).toBe(false);
    expect(source.closed).toBe(true);
  });
});
