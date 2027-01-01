import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import {
  readSavedToken,
  startCustomerPage,
  webAudioChime,
  type Env,
  type PageConfig,
  type PushBridge,
} from "./client";
import { darkTheme } from "@ordorago/shared/tokens";
import { WAIT_CYCLE_MS, type Messages, type OrderView } from "./view";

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
let chime: {
  unlock: ReturnType<typeof vi.fn>;
  play: ReturnType<typeof vi.fn>;
  sample: ReturnType<typeof vi.fn>;
  asleep: ReturnType<typeof vi.fn>;
  pageHidden: ReturnType<typeof vi.fn>;
};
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
  messages: { ...en.customer, web: en.customerWeb } as unknown as Messages,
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
  chime = {
    unlock: vi.fn(),
    play: vi.fn(),
    sample: vi.fn(),
    asleep: vi.fn(() => false),
    pageHidden: vi.fn(),
  };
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
    expect(text()).toContain("034");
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

  it("says the restaurant is busy when it has too many new numbers this minute", async () => {
    answer("POST /v1/public/branches/demqr234/connect", {
      status: 429,
      body: { code: "branch_busy" },
    });
    start();
    (root.querySelector("#number") as HTMLInputElement).value = "34";
    root
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flush();
    expect(text()).toContain("Lots of orders right now");
    expect(text()).not.toContain("Too many tries");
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

  it("a re-render never restarts the dish in the window: it picks up the page clock's phase", async () => {
    now = 1_000_000;
    await connected(view({ queuePosition: 3 }));
    expect(root.querySelector(".going .art")).not.toBeNull();
    expect(root.style.getPropertyValue("--wait-phase")).toBe(`${-(1_000_000 % WAIT_CYCLE_MS)}ms`);
    now += 1234;
    lastStream().emit("order", view({ queuePosition: 2 }));
    await flush();
    expect(root.style.getPropertyValue("--wait-phase")).toBe(`${-(1_001_234 % WAIT_CYCLE_MS)}ms`);
  });

  it("the browser's own bars take the shop's colour, and lime only while READY is up", async () => {
    document.head.innerHTML = `<meta name="theme-color" content="#C22F1D"><style>.screen.ready{background:${darkTheme.signalLime}}</style>`;
    const bar = document.head.querySelector("meta") as HTMLMetaElement;
    await connected();
    expect(bar.content).toBe("#C22F1D");
    lastStream().emit("order", view({ status: "READY" }));
    await flush();
    await vi.advanceTimersByTimeAsync(700);
    expect(bar.content).toBe("rgb(200, 240, 49)");
    lastStream().emit("order", view({ status: "COLLECTED" }));
    await flush();
    expect(bar.content).toBe("#C22F1D");
    document.head.innerHTML = "";
  });

  it("recall: back to Preparing with the message, politely, with no sound", async () => {
    await connected();
    lastStream().emit("order", view({ status: "READY" }));
    await flush();
    chime.play.mockClear();
    lastStream().emit("order", view({ recalled: true, queuePosition: null }));
    await flush();
    expect(text()).toContain("Sorry, it isn't ready yet");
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

  it.each([
    ["collected", { status: "COLLECTED" }, "Enjoy your meal!"],
    ["taken back", { status: "WAITING", recalled: true }, "Your order needs a little more time."],
  ] as const)(
    "I'm coming, answered after the staff's news (%s): the news stays",
    async (_, news, words) => {
      await connected();
      lastStream().emit("order", view({ status: "READY" }));
      await flush();
      let reply: (r: { status: number; body: unknown }) => void = () => undefined;
      answer(`POST /v1/public/orders/${TOKEN}/acknowledge`, new Promise((r) => (reply = r)));
      (root.querySelector('[data-action="coming"]') as HTMLElement).click();
      lastStream().emit("order", view(news));
      await flush();
      reply({ status: 200, body: view({ status: "READY", acknowledged: true }) });
      await flush();
      expect(text()).toContain(words);
      expect(text()).not.toContain("You're on your way!");
    },
  );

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

  // Found on the staging phone run: a collected order reopened from the saved token had no
  // way back to Connect, so the next visit the same day was stuck on it
  const collectedAnswer = () =>
    answer(`GET /v1/public/orders/${TOKEN}`, {
      status: 200,
      body: view({ status: "COLLECTED", queuePosition: null }),
    });

  it("scanning again or a reload after Collected comes back to the same page (decision 95)", async () => {
    collectedAnswer();
    start(true).stop();
    await flush();
    for (const later of [0, 5 * 60 * 60_000]) {
      now += later;
      collectedAnswer();
      const page = start();
      await flush();
      expect(text()).toContain("#034 collected");
      expect(root.querySelector("form")).toBeNull();
      page.stop();
    }
  });

  it.each(["rated", "not now"])(
    "%s: a reload stays on the thank you page, and a new order needs a yes",
    async (how) => {
      collectedAnswer();
      let page = start(true);
      await flush();
      (root.querySelector('[data-action="later"]') as HTMLElement).click();
      page.stop();
      answer(`GET /v1/public/orders/${TOKEN}`, {
        status: 200,
        body: view({ status: "COLLECTED", rating: how === "rated" ? 5 : null }),
      });
      page = start();
      await flush();
      expect(page.screen.kind).toBe("after");
      expect(text()).toContain("Thank you!");
      expect(text().includes("will see your rating")).toBe(how === "rated");

      const press = (action: string) =>
        (root.querySelector(`[data-action="${action}"]`) as HTMLElement).click();
      press("add");
      expect(root.querySelector("h1")?.textContent).toBe("Start a new order?");
      press("back");
      expect(page.screen.kind).toBe("after");
      expect(store.has("ordorago:order:demqr234")).toBe(true);
      press("add");
      press("new");
      expect(root.querySelector("form")).not.toBeNull();
      expect(store.has("ordorago:order:demqr234")).toBe(false);
    },
  );

  it.each(["CANCELLED", "EXPIRED"] as const)(
    "%s: a reload says so again, with the same way to order again",
    async (status) => {
      for (let i = 0; i < 2; i += 1) {
        answer(`GET /v1/public/orders/${TOKEN}`, { status: 200, body: view({ status }) });
        const page = start(i === 0);
        await flush();
        expect(page.screen).toMatchObject({ kind: "order", order: { status } });
        expect(root.querySelector('[data-action="add"]')?.textContent).toBe("Order again");
        page.stop();
      }
    },
  );

  it("taken back by staff after the thank you, and ready again: it rings", async () => {
    await connected();
    lastStream().emit("order", view({ status: "COLLECTED" }));
    await flush();
    (root.querySelector('[data-action="add"]') as HTMLElement).click();
    lastStream().emit("order", view({ status: "READY" }));
    await flush();
    expect(root.querySelector(".screen.ready")).not.toBeNull();
    expect(chime.play).toHaveBeenCalled();
  });
});

describe("decision 35: the page never relies on the live stream alone", () => {
  const status = `GET /v1/public/orders/${TOKEN}`;

  it("a stream that delivers nothing within 6 seconds: the page checks the status every 5 seconds", async () => {
    // e.g. a proxy on the phone's network path that holds the stream back
    await connected();
    answer(status, { status: 200, body: view() }, { status: 200, body: view({ status: "READY" }) });
    await vi.advanceTimersByTimeAsync(5_900);
    expect(calls).not.toContain(status);
    await vi.advanceTimersByTimeAsync(200);
    await flush();
    expect(calls.filter((c) => c === status)).toHaveLength(1);
    expect(root.querySelector(".screen.ready")).toBeNull();
    await vi.advanceTimersByTimeAsync(5_000);
    await flush();
    expect(calls.filter((c) => c === status)).toHaveLength(2);
    // READY found by the check: the full moment, sound included
    expect(root.querySelector(".screen.ready")).not.toBeNull();
    expect(chime.play).toHaveBeenCalled();
  });

  it("a stream that delivers needs no checks, pings keep it trusted", async () => {
    await connected();
    lastStream().emit("order", view());
    for (let i = 0; i < 6; i += 1) {
      await vi.advanceTimersByTimeAsync(25_000);
      lastStream().emit("ping", {});
    }
    await flush();
    expect(calls).not.toContain(status);
  });

  it("a stream that goes quiet for 40 seconds: the page checks the status and reopens it", async () => {
    await connected();
    const first = lastStream();
    first.emit("order", view());
    answer(status, { status: 200, body: view() });
    await vi.advanceTimersByTimeAsync(39_000);
    expect(calls).not.toContain(status);
    await vi.advanceTimersByTimeAsync(2_000);
    await flush();
    expect(calls).toContain(status);
    expect(first.closed).toBe(true);
    expect(FakeEventSource.all).toHaveLength(2);
  });

  it("checks stop once the stream delivers again", async () => {
    await connected();
    answer(status, { status: 200, body: view() }, { status: 200, body: view() });
    await vi.advanceTimersByTimeAsync(6_100);
    await flush();
    const checks = calls.filter((c) => c === status).length;
    lastStream().emit("order", view());
    await vi.advanceTimersByTimeAsync(20_000);
    await flush();
    expect(calls.filter((c) => c === status)).toHaveLength(checks);
  });

  it("a check still in flight when checking stops and starts again never makes two loops", async () => {
    // Security review: phone locked during a check, unlocked later
    await connected();
    let release!: (a: { status: number; body?: unknown }) => void;
    answer(status, new Promise((r) => (release = r)));
    await vi.advanceTimersByTimeAsync(6_100); // first check starts and hangs
    lastStream().emit("order", view()); // stream delivers: checking stops
    for (let i = 0; i < 10; i += 1) answer(status, { status: 200, body: view() });
    await vi.advanceTimersByTimeAsync(40_100); // stream goes quiet: checking starts again
    release({ status: 200, body: view() }); // the old check finally answers
    await flush();
    const before = calls.filter((c) => c === status).length;
    await vi.advanceTimersByTimeAsync(10_000);
    await flush();
    // One loop: two more checks in 10 s, not four
    expect(calls.filter((c) => c === status).length - before).toBe(2);
  });

  it("a failed check (e.g. 429) slows down to every 15 seconds", async () => {
    await connected();
    for (let i = 0; i < 5; i += 1) answer(status, { status: 429 });
    await vi.advanceTimersByTimeAsync(6_100);
    await flush();
    expect(calls.filter((c) => c === status)).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(14_000);
    expect(calls.filter((c) => c === status)).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_100);
    await flush();
    expect(calls.filter((c) => c === status)).toHaveLength(2);
  });

  it("no checks once the order is finished", async () => {
    await connected();
    lastStream().emit("order", view({ status: "CANCELLED", cancelReason: "other" }));
    await vi.advanceTimersByTimeAsync(60_000);
    await flush();
    expect(calls).not.toContain(status);
  });
});

describe("the READY alarm: pager-style, until I'm coming (decision 35)", () => {
  async function ready() {
    await connected();
    lastStream().emit("order", view({ status: "READY", queuePosition: null }));
    await flush();
  }

  it("repeats the pager beeps and the vibration every 3 seconds", async () => {
    await ready();
    expect(chime.play).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(chime.play).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(chime.play).toHaveBeenCalledTimes(3);
    expect(vibrate).toHaveBeenCalledTimes(3);
  });

  it("stops when the customer taps I'm coming", async () => {
    await ready();
    answer(`POST /v1/public/orders/${TOKEN}/acknowledge`, {
      status: 200,
      body: view({ status: "READY", acknowledged: true }),
    });
    (root.querySelector('[data-action="coming"]') as HTMLElement).click();
    await flush();
    chime.play.mockClear();
    vibrate.mockClear();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(chime.play).not.toHaveBeenCalled();
    expect(vibrate).not.toHaveBeenCalled();
  });

  it("the mute button silences it at once; the vibration and the screen stay", async () => {
    await ready();
    (root.querySelector('[data-action="mute"]') as HTMLElement).click();
    chime.play.mockClear();
    await vi.advanceTimersByTimeAsync(9_000);
    expect(chime.play).not.toHaveBeenCalled();
    expect(vibrate.mock.calls.length).toBeGreaterThan(1);
    expect(root.querySelector(".screen.ready")).not.toBeNull();
  });

  it.each([
    ["a recall", view({ recalled: true, queuePosition: null })],
    ["Collected", view({ status: "COLLECTED" })],
    ["a cancellation", view({ status: "CANCELLED", cancelReason: "other" })],
  ])("stops on %s", async (_name, next) => {
    await ready();
    lastStream().emit("order", next);
    await flush();
    chime.play.mockClear();
    vibrate.mockClear();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(chime.play).not.toHaveBeenCalled();
    expect(vibrate).not.toHaveBeenCalled();
  });

  it("does not ring for a READY found when the page is reopened (no tap yet, no surprise)", async () => {
    answer(`GET /v1/public/orders/${TOKEN}`, { status: 200, body: view({ status: "READY" }) });
    start(true);
    await flush();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(root.querySelector(".screen.ready")).not.toBeNull();
    expect(chime.play).not.toHaveBeenCalled();
  });
});

describe("sound unlocking", () => {
  it("any tap on the page switches the sound on, not only the buttons", async () => {
    await connected();
    chime.unlock.mockClear();
    root.querySelector("h1")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    document.body.dispatchEvent(new Event("touchend", { bubbles: true }));
    expect(chime.unlock).toHaveBeenCalledTimes(2);
  });

  describe("after a lock (iOS stops the sound until the next tap)", () => {
    const HINT = "Tap anywhere to turn sound back on.";
    function wake() {
      Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
    }

    it("tells the sound when the page hides (lock, app switch)", async () => {
      await connected();
      Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
      expect(chime.pageHidden).toHaveBeenCalledTimes(1);
    });

    it("says so when the page comes back and its sound is asleep", async () => {
      await connected();
      expect(text()).not.toContain(HINT);
      chime.asleep.mockReturnValue(true);
      answer(`GET /v1/public/orders/${TOKEN}`, { status: 200, body: view() });
      wake();
      await flush();
      expect(text()).toContain(HINT);
      expect(root.querySelector('[role="status"]')?.textContent).toContain(HINT);
    });

    it("the hint goes at the first tap, which wakes the sound", async () => {
      await connected();
      chime.asleep.mockReturnValue(true);
      answer(`GET /v1/public/orders/${TOKEN}`, { status: 200, body: view({ status: "READY" }) });
      wake();
      await flush();
      expect(text()).toContain(HINT);
      chime.unlock.mockImplementation(() => chime.asleep.mockReturnValue(false));
      document.body.dispatchEvent(new Event("touchend", { bubbles: true }));
      await flush();
      expect(text()).not.toContain(HINT);
      expect(chime.unlock).toHaveBeenCalled();
    });

    it("no hint when the customer muted the page, or once the order is collected", async () => {
      await connected();
      chime.asleep.mockReturnValue(true);
      (root.querySelector('[data-action="mute"]') as HTMLElement).click();
      chime.asleep.mockReturnValue(true);
      answer(`GET /v1/public/orders/${TOKEN}`, { status: 200, body: view() });
      wake();
      await flush();
      expect(text()).not.toContain(HINT);
      (root.querySelector('[data-action="mute"]') as HTMLElement).click();
      chime.asleep.mockReturnValue(true);
      answer(`GET /v1/public/orders/${TOKEN}`, {
        status: 200,
        body: view({ status: "COLLECTED", queuePosition: null }),
      });
      wake();
      await flush();
      expect(text()).not.toContain(HINT);
    });
  });
});

describe("webAudioChime: the pager sound in a real browser", () => {
  class FakeAudioContext {
    static made: FakeAudioContext[] = [];
    state: "suspended" | "running" | "interrupted" | "closed" = "suspended";
    currentTime = 10;
    destination = {};
    resumed = 0;
    /** Like an iPhone after a lock: resume() is accepted but the sound stays off. */
    stuck = false;
    oscillators: { type: string; frequency: number; start: number; stop: number }[] = [];
    buffersPlayed = 0;
    constructor() {
      FakeAudioContext.made.push(this);
    }
    resume() {
      this.resumed += 1;
      if (!this.stuck) this.state = "running";
      return Promise.resolve();
    }
    close() {
      this.state = "closed";
      return Promise.resolve();
    }
    createOscillator() {
      const osc = { type: "", frequency: 0, start: 0, stop: 0 };
      this.oscillators.push(osc);
      return {
        set type(v: string) {
          osc.type = v;
        },
        frequency: { setValueAtTime: (f: number) => void (osc.frequency = f) },
        connect: (n: unknown) => n,
        start: (at: number) => void (osc.start = at),
        stop: (at: number) => void (osc.stop = at),
      };
    }
    createGain() {
      return {
        gain: {
          setValueAtTime: () => undefined,
          linearRampToValueAtTime: () => undefined,
          exponentialRampToValueAtTime: () => undefined,
        },
        connect: (n: unknown) => n,
      };
    }
    createBuffer() {
      return {};
    }
    createBufferSource() {
      return {
        buffer: null,
        connect: (n: unknown) => n,
        start: () => void (this.buffersPlayed += 1),
      };
    }
  }

  const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15";
  const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/142.0";

  function fakeWindow(audioSession?: { type: string }, userAgent = ANDROID) {
    FakeAudioContext.made = [];
    return {
      AudioContext: FakeAudioContext,
      navigator: { userAgent, maxTouchPoints: 5, ...(audioSession ? { audioSession } : {}) },
    } as unknown as Window;
  }

  it("the first tap creates the sound, wakes it and plays a silent sound (iPhone unlock)", async () => {
    const chimeIn = webAudioChime(fakeWindow());
    chimeIn.unlock();
    const ctx = FakeAudioContext.made[0] as FakeAudioContext;
    expect(ctx.resumed).toBe(1);
    expect(ctx.buffersPlayed).toBe(1);
  });

  it("asks the iPhone for playback audio, so the silent switch does not mute the alarm", () => {
    const session = { type: "auto" };
    webAudioChime(fakeWindow(session)).unlock();
    expect(session.type).toBe("playback");
  });

  it("a first touch is answered with two beeps, not the alarm", async () => {
    const chimeIn = webAudioChime(fakeWindow());
    chimeIn.sample();
    await chimeIn.unlock();
    chimeIn.sample();
    expect((FakeAudioContext.made[0] as FakeAudioContext).oscillators).toHaveLength(2);
  });

  it("wakes the sound again before ringing (iOS pauses it in the background)", async () => {
    const chimeIn = webAudioChime(fakeWindow());
    chimeIn.unlock();
    const ctx = FakeAudioContext.made[0] as FakeAudioContext;
    await Promise.resolve();
    ctx.state = "interrupted";
    chimeIn.play();
    await Promise.resolve();
    await Promise.resolve();
    expect(ctx.resumed).toBe(2);
    expect(ctx.oscillators.length).toBeGreaterThan(0);
  });

  it("sounds like a pager: two bursts of four sharp beeps, high and square", async () => {
    const chimeIn = webAudioChime(fakeWindow());
    chimeIn.unlock();
    const ctx = FakeAudioContext.made[0] as FakeAudioContext;
    chimeIn.play();
    await Promise.resolve();
    await Promise.resolve();
    expect(ctx.oscillators).toHaveLength(8);
    for (const osc of ctx.oscillators) {
      expect(osc.type).toBe("square");
      expect(osc.frequency).toBeGreaterThanOrEqual(2_500);
      expect(osc.stop - osc.start).toBeLessThanOrEqual(0.12);
    }
    // Shorter than the 3-second repeat, so bursts never overlap
    const last = Math.max(...ctx.oscillators.map((o) => o.stop));
    expect(last - ctx.currentTime).toBeLessThan(3);
  });

  it("a tap after a lock replaces sound iOS will not wake (found on the staging iPhone)", async () => {
    const chimeIn = webAudioChime(fakeWindow());
    chimeIn.unlock();
    const first = FakeAudioContext.made[0] as FakeAudioContext;
    // The phone was locked: iOS interrupts the sound and resume() no longer brings it back
    first.state = "interrupted";
    first.stuck = true;
    expect(chimeIn.asleep()).toBe(true);
    chimeIn.unlock();
    expect(first.state).toBe("closed");
    const fresh = FakeAudioContext.made[1] as FakeAudioContext;
    expect(fresh.buffersPlayed).toBe(1);
    expect(chimeIn.asleep()).toBe(false);
    chimeIn.play();
    await Promise.resolve();
    expect(fresh.oscillators).toHaveLength(8);
    expect(first.oscillators).toHaveLength(0);
  });

  it("iPhone: once the page was hidden its sound is not trusted, even if it says running", async () => {
    // Staging iPhone, 3 December 2026: after a lock the context still reported "running"
    // and played nothing; only a context made fresh inside a tap (a reload) rang
    const chimeIn = webAudioChime(fakeWindow(undefined, IPHONE));
    chimeIn.unlock();
    const first = FakeAudioContext.made[0] as FakeAudioContext;
    chimeIn.pageHidden();
    expect(first.state).toBe("running");
    expect(chimeIn.asleep()).toBe(true);
    chimeIn.unlock();
    expect(first.state).toBe("closed");
    const fresh = FakeAudioContext.made[1] as FakeAudioContext;
    expect(fresh.buffersPlayed).toBe(1);
    expect(chimeIn.asleep()).toBe(false);
    chimeIn.play();
    await Promise.resolve();
    expect(fresh.oscillators).toHaveLength(8);
  });

  it("iPad in desktop mode counts as an iPhone (it says Macintosh, with touch)", () => {
    const chimeIn = webAudioChime(
      fakeWindow(undefined, "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15"),
    );
    chimeIn.unlock();
    chimeIn.pageHidden();
    expect(chimeIn.asleep()).toBe(true);
  });

  it("Android keeps its sound when the page hides: no rebuild, no hint", () => {
    const chimeIn = webAudioChime(fakeWindow());
    chimeIn.unlock();
    chimeIn.pageHidden();
    expect(chimeIn.asleep()).toBe(false);
    chimeIn.unlock();
    expect(FakeAudioContext.made).toHaveLength(1);
  });

  it("hidden before the first tap: nothing to distrust yet", () => {
    const chimeIn = webAudioChime(fakeWindow(undefined, IPHONE));
    chimeIn.pageHidden();
    expect(chimeIn.asleep()).toBe(false);
  });

  it("a tap leaves working sound alone", () => {
    const chimeIn = webAudioChime(fakeWindow());
    chimeIn.unlock();
    chimeIn.unlock();
    expect(FakeAudioContext.made).toHaveLength(1);
  });

  it("is not asleep before the first tap: the page asks for that tap in its own way", () => {
    expect(webAudioChime(fakeWindow()).asleep()).toBe(false);
  });

  it("does nothing before the first tap (browsers would block it anyway)", () => {
    const chimeIn = webAudioChime(fakeWindow());
    chimeIn.play();
    expect(FakeAudioContext.made).toHaveLength(0);
  });
});

describe("web push (Task 15): one Allow tap at Connect", () => {
  const KEY = `B${"k".repeat(86)}`;
  const SUB = {
    endpoint: "https://fcm.googleapis.com/fcm/send/x",
    expirationTime: null,
    keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) },
  };
  let bridge: {
    available: ReturnType<typeof vi.fn>;
    permission: ReturnType<typeof vi.fn>;
    ask: ReturnType<typeof vi.fn>;
    subscribe: ReturnType<typeof vi.fn>;
    forget: ReturnType<typeof vi.fn>;
  };
  beforeEach(() => {
    bridge = {
      available: vi.fn(() => true),
      permission: vi.fn(() => "default"),
      ask: vi.fn(async () => "granted"),
      subscribe: vi.fn(async () => SUB),
      forget: vi.fn(),
    };
  });

  async function connectWith(options: { pushKey?: string | null; push?: unknown } = {}) {
    answer("POST /v1/public/branches/demqr234/connect", {
      status: 201,
      body: { token: TOKEN, order: view() },
    });
    answer(`POST /v1/public/orders/${TOKEN}/subscriptions`, { status: 201, body: {} });
    const page = startCustomerPage(
      root,
      { ...config, pushKey: options.pushKey === undefined ? KEY : options.pushKey },
      { ...env(), push: (options.push === undefined ? bridge : options.push) as PushBridge | null },
    );
    pages.push(page);
    (root.querySelector("#number") as HTMLInputElement).value = "34";
    root
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flush();
    return page;
  }

  it("asks inside the Connect tap, then subscribes and hands the subscription to the API", async () => {
    await connectWith();
    expect(bridge.ask).toHaveBeenCalledTimes(1);
    expect(bridge.subscribe).toHaveBeenCalledWith(KEY, {
      code: "demqr234",
      token: TOKEN,
      at: now,
    });
    expect(calls).toContain(`POST /v1/public/orders/${TOKEN}/subscriptions`);
    const init = fakeFetch.mock.calls.find((c) => String(c[0]).endsWith("/subscriptions"))?.[1];
    expect(JSON.parse(String(init?.body))).toEqual({ subscription: SUB, locale: "en" });
  });

  it("the number is changed while the phone still asks: that order gets no alerts", async () => {
    let allow: (p: "granted") => void = () => undefined;
    bridge.ask.mockImplementation(() => new Promise((resolve) => (allow = resolve)));
    await connectWith();
    (root.querySelector('[data-action="change"]') as HTMLElement).click();
    allow("granted");
    await flush();
    expect(bridge.subscribe).not.toHaveBeenCalled();
    expect(calls).not.toContain(`POST /v1/public/orders/${TOKEN}/subscriptions`);
  });

  it("the prompt starts before the server answers (browsers allow it only right after a tap)", async () => {
    let order = "";
    bridge.ask.mockImplementation(async () => {
      order += "ask ";
      return "granted";
    });
    fakeFetch.mockImplementationOnce(async () => {
      order += "connect ";
      return new Response(JSON.stringify({ token: TOKEN, order: view() }), { status: 201 });
    });
    await connectWith();
    expect(order.trim()).toBe("ask connect");
  });

  it("refused: nothing subscribed, the page goes on as before", async () => {
    bridge.ask.mockResolvedValue("denied");
    await connectWith();
    expect(bridge.subscribe).not.toHaveBeenCalled();
    expect(calls).not.toContain(`POST /v1/public/orders/${TOKEN}/subscriptions`);
    expect(text()).toContain("034");
  });

  it("never asks where push can't work (iPhone Safari outside the Home Screen)", async () => {
    await connectWith({ push: null });
    expect(calls).not.toContain(`POST /v1/public/orders/${TOKEN}/subscriptions`);
  });

  it("never asks when push is off on the server (no key)", async () => {
    await connectWith({ pushKey: null });
    expect(bridge.ask).not.toHaveBeenCalled();
  });

  it("already allowed: no prompt, just subscribes", async () => {
    bridge.permission.mockReturnValue("granted");
    await connectWith();
    expect(bridge.ask).not.toHaveBeenCalled();
    expect(bridge.subscribe).toHaveBeenCalled();
  });

  it("a failing subscription never breaks the page", async () => {
    bridge.subscribe.mockRejectedValue(new Error("push service down"));
    await connectWith();
    expect(text()).toContain("034");
  });

  it("reopening the page with push allowed renews the subscription, without a prompt", async () => {
    bridge.permission.mockReturnValue("granted");
    answer(`GET /v1/public/orders/${TOKEN}`, { status: 200, body: view() });
    answer(`POST /v1/public/orders/${TOKEN}/subscriptions`, { status: 201, body: {} });
    store.set("ordorago:order:demqr234", JSON.stringify({ token: TOKEN, at: now }));
    pages.push(
      startCustomerPage(
        root,
        { ...config, pushKey: KEY },
        { ...env(), push: bridge as unknown as PushBridge },
      ),
    );
    await flush();
    expect(bridge.ask).not.toHaveBeenCalled();
    expect(calls).toContain(`POST /v1/public/orders/${TOKEN}/subscriptions`);
  });

  it("Change number tells the service worker to forget the order", async () => {
    await connectWith();
    (root.querySelector('[data-action="change"]') as HTMLElement).click();
    expect(bridge.forget).toHaveBeenCalledWith("demqr234", TOKEN);
  });
});

describe("Task 16: the alert card and pager mode", () => {
  const KEY = `B${"k".repeat(86)}`;
  const SUB = { endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: {} };
  let release: ReturnType<typeof vi.fn>;
  let keepAwake: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    release = vi.fn();
    keepAwake = vi.fn(async () => release);
  });

  function bridge(permission: "default" | "granted" | "denied", answer = permission) {
    return {
      permission: vi.fn(() => permission),
      ask: vi.fn(async () => answer),
      subscribe: vi.fn(async () => SUB),
      forget: vi.fn(),
    };
  }

  async function connectWith(push: unknown, subscribeStatus = 201) {
    answer("POST /v1/public/branches/demqr234/connect", {
      status: 201,
      body: { token: TOKEN, order: view() },
    });
    answer(`POST /v1/public/orders/${TOKEN}/subscriptions`, { status: subscribeStatus, body: {} });
    const page = startCustomerPage(root, { ...config, pushKey: push ? KEY : null }, {
      ...env(),
      push: push as PushBridge | null,
      keepAwake,
    } as Env);
    pages.push(page);
    (root.querySelector("#number") as HTMLInputElement).value = "34";
    root
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flush();
    return page;
  }
  const cardState = () => root.querySelector(".card.alert")?.getAttribute("data-alert");

  it("push allowed and subscribed: Alerts are on", async () => {
    await connectWith(bridge("default", "granted"));
    expect(cardState()).toBe("alertsOn");
  });

  it("push refused: the pager offer", async () => {
    await connectWith(bridge("default", "denied"));
    expect(cardState()).toBe("offerPager");
  });

  it("prompt dismissed without an answer: Turn on alerts, which asks again", async () => {
    const b = bridge("default", "default");
    await connectWith(b);
    expect(cardState()).toBe("offerPush");
    b.ask.mockResolvedValue("granted");
    answer(`POST /v1/public/orders/${TOKEN}/subscriptions`, { status: 201, body: {} });
    (root.querySelector('[data-action="alerts"]') as HTMLElement).click();
    await flush();
    expect(cardState()).toBe("alertsOn");
  });

  it("no push on this phone (iPhone Safari): the pager offer", async () => {
    await connectWith(null);
    expect(cardState()).toBe("offerPager");
  });

  it("the subscription refused by the server: the pager offer instead", async () => {
    await connectWith(bridge("default", "granted"), 409);
    expect(cardState()).toBe("offerPager");
  });

  it("Keep my phone as pager: screen kept on, sound switched on, pager mode shown", async () => {
    await connectWith(null);
    chime.unlock.mockClear();
    (root.querySelector('[data-action="pager"]') as HTMLElement).click();
    await flush();
    expect(keepAwake).toHaveBeenCalledTimes(1);
    expect(chime.unlock).toHaveBeenCalled();
    expect(cardState()).toBe("pagerOn");
  });

  it("pager mode takes the screen lock again whenever the page comes back", async () => {
    await connectWith(null);
    (root.querySelector('[data-action="pager"]') as HTMLElement).click();
    await flush();
    answer(`GET /v1/public/orders/${TOKEN}`, { status: 200, body: view() });
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
    await flush();
    expect(keepAwake).toHaveBeenCalledTimes(2);
  });

  it("Turn off pager mode lets the screen sleep again", async () => {
    await connectWith(null);
    (root.querySelector('[data-action="pager"]') as HTMLElement).click();
    await flush();
    (root.querySelector('[data-action="pager-off"]') as HTMLElement).click();
    await flush();
    expect(release).toHaveBeenCalled();
    expect(cardState()).toBe("offerPager");
  });

  it("a phone that can't keep its screen on still gets pager mode (sound on, page open)", async () => {
    keepAwake.mockResolvedValue(null);
    await connectWith(null);
    (root.querySelector('[data-action="pager"]') as HTMLElement).click();
    await flush();
    expect(cardState()).toBe("pagerOn");
  });

  it("the card animates only when a tap changes it, never on a live update", async () => {
    const animate = vi.fn(() => ({ onfinish: null, cancel: vi.fn() }));
    Element.prototype.animate = animate as unknown as Element["animate"];
    await connectWith(null);
    animate.mockClear();
    lastStream().emit("order", view({ queuePosition: 1 }));
    await flush();
    expect(animate).not.toHaveBeenCalled();
    (root.querySelector('[data-action="pager"]') as HTMLElement).click();
    await flush();
    expect(animate).toHaveBeenCalled();
    delete (Element.prototype as { animate?: unknown }).animate;
  });

  it("pager mode ends with the order: the screen may sleep once it is collected", async () => {
    await connectWith(null);
    (root.querySelector('[data-action="pager"]') as HTMLElement).click();
    await flush();
    lastStream().emit("order", view({ status: "COLLECTED" }));
    await flush();
    expect(release).toHaveBeenCalled();
  });
});

describe("collected: the private star rating", () => {
  async function collected() {
    const page = await connected();
    lastStream().emit("order", view({ status: "COLLECTED", queuePosition: null }));
    await flush();
    return page;
  }
  const star = (n: number) =>
    root.querySelector<HTMLInputElement>(`input[name="rating"][value="${n}"]`) as HTMLInputElement;
  function choose(n: number) {
    star(n).checked = true;
    star(n).dispatchEvent(new Event("change", { bubbles: true }));
  }
  const PUT = `POST /v1/public/orders/${TOKEN}/rating`;

  it("the invitation rises in once, at the moment the order is collected", async () => {
    await collected();
    expect(root.querySelector(".thanks")?.classList.contains("rise")).toBe(true);
  });

  it("one tap fills the stars at once and sends the rating once, after a short pause", async () => {
    await collected();
    answer(PUT, { status: 204 });
    choose(4);
    expect(root.querySelectorAll(".stars label.on")).toHaveLength(4);
    expect(calls).not.toContain(PUT);
    await vi.advanceTimersByTimeAsync(400);
    await flush();
    expect(calls.filter((c) => c === PUT)).toHaveLength(1);
    const body = fakeFetch.mock.calls.find(
      ([, init]) => init?.method === "POST" && String(init?.body).includes("rating"),
    )?.[1]?.body;
    expect(JSON.parse(String(body))).toEqual({ rating: 4 });
    expect(text()).toContain("Thank you! Kepykla will see your rating.");
    expect(announced("polite")).toBe("Thank you! Kepykla will see your rating.");
  });

  it("moving through stars quickly sends only the last one", async () => {
    await collected();
    answer(PUT, { status: 204 });
    choose(2);
    await vi.advanceTimersByTimeAsync(100);
    choose(3);
    await vi.advanceTimersByTimeAsync(100);
    choose(5);
    await vi.advanceTimersByTimeAsync(400);
    await flush();
    expect(calls.filter((c) => c === PUT)).toHaveLength(1);
    const body = fakeFetch.mock.calls.find(
      ([, init]) => init?.method === "POST" && String(init?.body).includes("rating"),
    )?.[1]?.body;
    expect(JSON.parse(String(body))).toEqual({ rating: 5 });
  });

  it("keeps focus on the chosen star after the screen redraws", async () => {
    await collected();
    answer(PUT, { status: 204 });
    star(3).focus();
    choose(3);
    expect(document.activeElement).toBe(star(3));
    await vi.advanceTimersByTimeAsync(400);
    await flush();
    expect(document.activeElement).toBe(star(3));
  });

  it("a refused rating empties the stars and says it was not sent", async () => {
    await collected();
    answer(PUT, { status: 500 });
    choose(2);
    await vi.advanceTimersByTimeAsync(400);
    await flush();
    expect(root.querySelectorAll(".stars label.on")).toHaveLength(0);
    expect(root.querySelector('[role="alert"]')?.textContent).toContain("could not be sent");
  });

  it("a later update from the server keeps the star chosen here", async () => {
    await collected();
    answer(PUT, { status: 204 });
    choose(5);
    await vi.advanceTimersByTimeAsync(400);
    await flush();
    lastStream().emit("order", view({ status: "COLLECTED", queuePosition: null }));
    await flush();
    expect(root.querySelectorAll(".stars label.on")).toHaveLength(5);
  });
});

describe("scanned from the order QR screen (decision 56)", () => {
  const CONNECT = "POST /v1/public/branches/demqr234/connect";
  const OTHER = "ZyXwVuTsRqPoNmLkJiHgFe";
  let dropTicket: ReturnType<typeof vi.fn<() => void>>;
  function scan(push?: PushBridge) {
    dropTicket = vi.fn<() => void>();
    const page = startCustomerPage(root, push ? { ...config, pushKey: "BKey" } : config, {
      ...env(),
      ticket: "abcdefgh2345",
      dropTicket,
      ...(push ? { push } : {}),
    });
    pages.push(page);
    return page;
  }
  const saveOld = () =>
    store.set("ordorago:order:demqr234", JSON.stringify({ token: OTHER, at: now }));

  it("opens the order with nothing to type", async () => {
    answer(CONNECT, { status: 201, body: { token: TOKEN, order: view() } });
    scan();
    expect(text()).toContain("Loading your order");
    expect(root.querySelector("#number")).toBeNull();
    await flush();
    expect(text()).toContain("034");
    expect(JSON.parse(fakeFetch.mock.calls.at(-1)?.[1]?.body as string)).toEqual({
      ticket: "abcdefgh2345",
    });
    expect(lastStream().url).toContain(TOKEN);
    expect(store.get("ordorago:order:demqr234")).toContain(TOKEN);
    expect(dropTicket).toHaveBeenCalledOnce();
  });

  it("opens at once, and the order this phone followed before stays one tap away", async () => {
    saveOld();
    answer(`GET /v1/public/orders/${OTHER}`, { status: 200, body: view({ number: "012" }) });
    answer(CONNECT, { status: 201, body: { token: TOKEN, order: view({ number: "035" }) } });
    scan();
    // Waking up meanwhile must not bring the old order back
    document.dispatchEvent(new Event("visibilitychange"));
    await flush();
    expect(text()).toContain("035");
    expect(calls).toEqual([CONNECT, `GET /v1/public/orders/${OTHER}`]);
    (root.querySelector('[data-action="home"]') as HTMLElement).click();
    expect([...root.querySelectorAll(".line strong")].map((n) => n.textContent)).toEqual([
      "035",
      "012",
    ]);
  });

  it("an old code says so and offers the number form", async () => {
    answer(CONNECT, { status: 410, body: { code: "ticket_expired" } });
    scan();
    await flush();
    expect(text()).toContain("This code is too old. Enter the number on your receipt.");
    expect(root.querySelector("#number")).not.toBeNull();
    expect(dropTicket).toHaveBeenCalledOnce();
  });

  it("an old code never takes away the order this phone still follows", async () => {
    saveOld();
    answer(CONNECT, { status: 410, body: { code: "ticket_expired" } });
    answer(`GET /v1/public/orders/${OTHER}`, { status: 200, body: view({ number: "012" }) });
    scan();
    await flush();
    expect(text()).toContain("012");
    expect(lastStream().url).toContain(OTHER);
  });

  it("tries again on a weak signal", async () => {
    answer(CONNECT, { status: 503 }, { status: 201, body: { token: TOKEN, order: view() } });
    scan();
    await flush();
    await vi.advanceTimersByTimeAsync(1_000);
    await flush();
    expect(text()).toContain("034");
  });

  it("keeps the code for a reload when nothing answers, until a typed number settles it", async () => {
    answer(CONNECT, { status: 503 }, { status: 503 }, { status: 503 });
    scan();
    await vi.advanceTimersByTimeAsync(3_500);
    await flush();
    expect(calls.filter((c) => c === CONNECT)).toHaveLength(3);
    expect(text()).toContain("We couldn't connect");
    expect(dropTicket).not.toHaveBeenCalled();

    // Typing the number instead settles it: the old code must not come back on a reload
    answer(CONNECT, { status: 201, body: { token: TOKEN, order: view() } });
    (root.querySelector("#number") as HTMLInputElement).value = "34";
    root
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flush();
    expect(text()).toContain("034");
    expect(dropTicket).toHaveBeenCalledOnce();
  });

  it("renews alerts quietly when this phone allowed them before, and never asks by itself", async () => {
    const push = {
      permission: vi.fn(() => "granted" as const),
      ask: vi.fn(async () => "granted" as const),
      subscribe: vi.fn(async () => ({ endpoint: "https://push.test/1" })),
      forget: vi.fn(),
    };
    answer(CONNECT, { status: 201, body: { token: TOKEN, order: view() } });
    answer(`POST /v1/public/orders/${TOKEN}/subscriptions`, { status: 201 });
    scan(push);
    await flush();
    expect(push.subscribe).toHaveBeenCalledOnce();
    expect(push.ask).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------- the one printed code

describe("scan first (decision 91)", () => {
  const KEY = "k".repeat(22);
  const START = "POST /v1/public/branches/demqr234/scan";
  const LOOK = `GET /v1/public/arrivals/${KEY}`;
  const RINGS = `POST /v1/public/arrivals/${KEY}/rings`;
  const scanning: PageConfig = { ...config, branch: { ...config.branch, scan: true } };
  const ok = (body: unknown) => ({ status: 200, body });
  const show = { state: "show", number: "43" };
  const following = { state: "following", token: TOKEN, order: view({ number: "43" }) };
  let page: ReturnType<typeof startCustomerPage>;
  const open = async (extra: Partial<Env> = {}) => {
    page = startCustomerPage(root, scanning, { ...env(), ...extra });
    pages.push(page);
    await flush();
  };
  const wait = async () => {
    await vi.advanceTimersByTimeAsync(3_000);
    await flush();
  };
  const touch = async () => {
    root.dispatchEvent(new Event("touchend", { bubbles: true }));
    await flush();
  };
  const scanned = async () => {
    answer(START, ok({ arrival: KEY, ...show }));
    await open();
  };

  it("shows the number at once with nothing they must press, then follows the order by itself", async () => {
    await scanned();
    expect(root.querySelector("h1")?.textContent).toBe("43 Show this number at the counter");
    expect(root.querySelectorAll("button")).toHaveLength(1);
    expect(announced("polite")).toContain("43");
    answer(LOOK, ok(show), ok(following));
    await wait();
    expect(page.screen.kind).toBe("show");
    await wait();
    expect(page.screen.kind).toBe("order");
    expect(announced("assertive")).toContain("Being prepared");
    expect(root.querySelector('[data-action="change"]')).toBeNull();
    expect(lastStream().url).toContain(TOKEN);
  });

  it("one touch anywhere lets it ring, and the counter hears of it once", async () => {
    await scanned();
    expect(root.querySelector(".ring")?.textContent).toContain("Tap so your phone rings");
    answer(RINGS, { status: 204 });
    await touch();
    await touch();
    expect(chime.unlock).toHaveBeenCalled();
    // They hear and feel at once that it works, once
    expect(chime.sample).toHaveBeenCalledTimes(1);
    expect(chime.play).not.toHaveBeenCalled();
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(root.querySelector(".ring")).toBeNull();
    expect(announced("polite")).toContain("Your phone will ring");
    expect(text()).toContain("Your phone will ring");
    expect(calls.filter((c) => c === RINGS)).toHaveLength(1);
  });

  it("a finger that only scrolled wakes nothing (Android): the bell stays, nobody is told", async () => {
    await scanned();
    chime.asleep.mockReturnValue(true);
    await touch();
    expect(root.querySelector(".ring")).not.toBeNull();
    expect(calls).not.toContain(RINGS);
    chime.asleep.mockReturnValue(false);
    answer(RINGS, { status: 204 });
    await touch();
    expect(root.querySelector(".ring")).toBeNull();
    expect(calls).toContain(RINGS);
  });

  it("not touched when it was accepted: the next screen asks again, and one tap does it", async () => {
    await scanned();
    answer(LOOK, ok(following));
    await wait();
    const ring = root.querySelector(".foot .ring") as HTMLElement;
    expect(ring.dataset.action).toBe("pager");
    answer(RINGS, { status: 204 });
    ring.click();
    await flush();
    expect(chime.sample).toHaveBeenCalledTimes(1);
    expect(calls).toContain(RINGS);
    expect(text()).toContain("Pager mode is on");
  });

  it("a tap where the sound can't start still offers alerts, and claims no sound", async () => {
    await scanned();
    answer(LOOK, ok(following));
    await wait();
    chime.asleep.mockReturnValue(true);
    document.body.click();
    await wait();
    expect(root.querySelector(".ring")).toBeNull();
    expect(root.querySelector(".card.alert")).not.toBeNull();
    expect(chime.sample).not.toHaveBeenCalled();
    expect(calls).not.toContain(RINGS);
  });

  it("the language menu stays open when the screen is drawn again", async () => {
    answer(START, ok({ arrival: KEY, ...show }));
    const french = { locale: "fr", name: "Français", current: false };
    const languages = [...scanning.languages, french];
    page = startCustomerPage(root, { ...scanning, languages }, env());
    pages.push(page);
    await flush();
    answer(LOOK, ok(following));
    await wait();
    const summary = () => root.querySelector(".langs summary") as HTMLElement;
    summary().focus();
    summary().click();
    (root.querySelector(".langs") as HTMLDetailsElement).open = true;
    answer(RINGS, { status: 204 });
    await wait();
    expect(root.querySelector(".ring")).toBeNull();
    expect((root.querySelector(".langs") as HTMLDetailsElement).open).toBe(true);
    expect(document.activeElement).toBe(summary());
  });

  it("a touch only after it was accepted still tells the counter", async () => {
    await scanned();
    answer(LOOK, ok(following));
    await wait();
    answer(RINGS, { status: 204 });
    await touch();
    expect(calls).toContain(RINGS);
  });

  it("accepted: says again that it rings, as an undo it never saw made the counter forget", async () => {
    await scanned();
    answer(RINGS, { status: 204 }, { status: 204 });
    await touch();
    answer(LOOK, ok(following));
    await wait();
    expect(calls.filter((c) => c === RINGS)).toHaveLength(2);
  });

  it("rings when it was ready before the page asked again", async () => {
    await scanned();
    answer(LOOK, ok({ ...following, order: view({ number: "43", status: "READY" }) }));
    await wait();
    expect(chime.play).toHaveBeenCalled();
  });

  it("scanning again or reloading keeps the number", async () => {
    await scanned();
    page.stop();
    answer(LOOK, ok(show));
    await open();
    expect(text()).toContain("43");
    expect(calls.filter((c) => c === START)).toHaveLength(1);
  });

  it("gone too long: a new number comes by itself", async () => {
    await scanned();
    answer(LOOK, { status: 410, body: { code: "scan_expired" } });
    answer(START, ok({ arrival: KEY, state: "show", number: "51" }));
    await wait();
    expect(text()).toContain("51");
  });

  it("no signal: the number stays, and it asks again later", async () => {
    await scanned();
    answer(LOOK, { status: 500 }, ok(following));
    await wait();
    expect(text()).toContain("43");
    await vi.advanceTimersByTimeAsync(15_000);
    await flush();
    expect(page.screen.kind).toBe("order");
  });

  it("a slip at the counter shows the number again; a real cancel says so", async () => {
    await scanned();
    answer(LOOK, ok(following), ok(show), ok(following));
    await wait();
    const cancelled = view({ number: "43", status: "CANCELLED" });
    lastStream().emit("order", cancelled);
    await flush();
    expect(page.screen).toMatchObject({ kind: "show", number: "43" });
    expect(store.has("ordorago:order:demqr234")).toBe(false);

    await wait();
    expect(page.screen.kind).toBe("order");
    answer(LOOK, ok({ ...following, order: cancelled }));
    lastStream().emit("order", cancelled);
    await flush();
    expect(text()).toContain("cancelled");
  });

  it("taken back and accepted again before the phone looked: it follows the new order", async () => {
    await scanned();
    answer(RINGS, { status: 204 }, { status: 204 });
    await touch();
    const next = "n".repeat(22);
    answer(LOOK, ok(following), ok({ ...following, token: next }));
    await wait();
    lastStream().emit("order", view({ number: "43", status: "CANCELLED" }));
    await flush();
    expect(page.screen.kind).toBe("order");
    expect(text()).not.toContain("cancelled");
    expect(lastStream().url).toContain(next);
    // The counter hears again that this phone rings, for each time it accepted it
    expect(calls.filter((c) => c === RINGS)).toHaveLength(3);
  });

  it("no signal when the counter took it back: asks again instead of saying cancelled", async () => {
    await scanned();
    answer(LOOK, ok(following), { status: 500 }, ok(show));
    await wait();
    lastStream().emit("order", view({ number: "43", status: "CANCELLED" }));
    await flush();
    expect(text()).not.toContain("cancelled");
    await vi.advanceTimersByTimeAsync(15_000);
    await flush();
    expect(page.screen).toMatchObject({ kind: "show", number: "43" });
  });

  it("the receipt's number takes the place of the one they waited with", async () => {
    await scanned();
    answer(LOOK, ok({ ...following, order: view({ number: "088" }) }));
    await wait();
    expect(text()).toContain("088");
    expect(text()).not.toContain("43");
  });
});

describe("the one printed code (decision 63)", () => {
  const SCAN = "23456789abcd";
  const START = "POST /v1/public/branches/demqr234/scan";
  const LOOK = `GET /v1/public/scans/${SCAN}`;
  const SAY = `POST /v1/public/scans/${SCAN}`;
  const scanning: PageConfig = { ...config, branch: { ...config.branch, scan: true } };
  const ok = (body: unknown) => ({ status: 200, body });
  const following = { state: "following", token: TOKEN, order: view() };
  let page: ReturnType<typeof startCustomerPage>;
  const open = async (extra: Partial<Env> = {}) => {
    page = startCustomerPage(root, scanning, { ...env(), ...extra });
    await flush();
  };
  const tap = async (action: string) => {
    (root.querySelector(`[data-action="${action}"]`) as HTMLElement).click();
    await flush();
  };
  const heading = () => root.querySelector("h1")?.textContent ?? "";
  afterEach(() => page.stop());

  it("opens the order; one tap confirms it and turns the alert on", async () => {
    answer(START, ok({ scan: SCAN, state: "early" }));
    answer(LOOK, ok({ state: "order", number: "034" }));
    answer(SAY, ok(following));
    await open();
    expect(heading()).toContain("034");
    expect(store.size).toBe(0);
    await tap("mine");
    expect(page.screen.kind).toBe("order");
    expect(lastStream().url).toContain(TOKEN);
    // No notifications here: the page keeps the phone awake and rings itself
    expect(root.querySelector('[data-alert="pagerOn"]')).toBeTruthy();
    expect(chime.unlock).toHaveBeenCalled();
  });

  it("too early: the order opens by itself when it is added", async () => {
    answer(START, ok({ scan: SCAN, state: "early" }));
    answer(LOOK, ok({ state: "early" }));
    answer(LOOK, ok({ state: "early" }), ok({ state: "order", number: "034" }));
    await open();
    expect(heading()).toBe("Almost there");
    await vi.advanceTimersByTimeAsync(6_100);
    expect(heading()).toContain("034");
  });

  it("still nothing after a while: typing the number becomes the button", async () => {
    answer(START, ok({ scan: SCAN, state: "early" }));
    answer(LOOK, ok({ state: "early" }));
    for (let i = 0; i < 9; i += 1) answer(LOOK, ok({ state: "early" }));
    await open();
    expect(root.querySelector(".foot .primary")).toBeNull();
    await vi.advanceTimersByTimeAsync(24_500);
    expect(root.querySelector(".foot .primary")?.textContent).toBe("Type my number");
  });

  it("not my number: choose from the newest", async () => {
    answer(START, ok({ scan: SCAN, state: "early" }));
    answer(LOOK, ok({ state: "order", number: "035" }));
    answer(SAY, ok({ state: "pick", numbers: ["034"] }), ok({ state: "order", number: "034" }));
    await open();
    await tap("not-mine");
    expect(root.querySelector(".pick")?.textContent).toBe("034");
    await tap("pick");
    expect(heading()).toContain("034");
  });

  describe("without a question (decision 86)", () => {
    const direct = { ...following, direct: true };
    const sent = () => JSON.parse(String(fakeFetch.mock.calls.at(-1)?.[1]?.body)) as unknown;

    it("asks for it, opens the order at once, and one tap turns the alert on", async () => {
      answer(START, ok({ scan: SCAN, state: "early" }));
      answer(LOOK, ok({ ...direct }));
      await open();
      expect(fakeFetch.mock.calls[0]?.[1]?.body).toBe('{"direct":true}');
      expect(page.screen.kind).toBe("order");
      expect(lastStream().url).toContain(TOKEN);
      expect(root.querySelector('[data-action="not-mine"]')?.textContent).toBe("Not my number");
      await tap("pager");
      expect(root.querySelector('[data-alert="pagerOn"]')).toBeTruthy();
    });

    it("an answer got lost: it is asked for again, with the same scan", async () => {
      answer(START, ok({ scan: SCAN, state: "early" }));
      answer(LOOK, { status: 503 }, ok(direct));
      await open();
      // They can type meanwhile
      expect(page.screen.kind).toBe("connect");
      await vi.advanceTimersByTimeAsync(15_000);
      expect(page.screen.kind).toBe("order");
      expect(calls.filter((c) => c === START)).toHaveLength(1);
    });

    it("alerts allowed before: they are on without a tap", async () => {
      answer(START, ok({ scan: SCAN, state: "early" }));
      answer(LOOK, ok({ state: "early" }), ok(direct));
      const subscribe = vi.fn(async () => null);
      const push = {
        permission: () => "granted" as const,
        ask: vi.fn(async () => "granted" as const),
        subscribe,
        forget: vi.fn(),
      } as unknown as PushBridge;
      page = startCustomerPage(root, { ...scanning, pushKey: "k" }, { ...env(), push });
      await flush();
      await vi.advanceTimersByTimeAsync(3_100);
      expect(page.screen.kind).toBe("order");
      expect(subscribe).toHaveBeenCalledTimes(1);
    });

    it("the tap on their number is the only one", async () => {
      answer(START, ok({ scan: SCAN, state: "early" }));
      answer(LOOK, ok({ state: "pick", numbers: ["035", "034"] }));
      answer(SAY, ok(direct));
      await open();
      await tap("pick");
      expect(page.screen.kind).toBe("order");
    });

    it("not my number: that order is forgotten, and they choose", async () => {
      answer(START, ok({ scan: SCAN, state: "early" }));
      answer(LOOK, ok({ ...direct }));
      answer(SAY, ok({ state: "pick", numbers: ["035"] }));
      await open();
      const stream = lastStream();
      await tap("not-mine");
      expect(sent()).toEqual({ action: "no", number: "034" });
      expect(page.screen).toMatchObject({ kind: "pick", numbers: ["035"] });
      expect(stream.closed).toBe(true);
      expect(store.size).toBe(0);
    });

    it("not my number is still there after a reload, or another language", async () => {
      answer(START, ok({ scan: SCAN, state: "early" }));
      answer(LOOK, ok({ ...direct }));
      await open();
      page.stop();
      // A reload is a new document: the old page's listeners are gone with it
      root.replaceWith((root = root.cloneNode() as HTMLElement));
      answer(`GET /v1/public/orders/${TOKEN}`, ok(view()));
      answer(SAY, ok({ state: "type" }));
      await open();
      await tap("not-mine");
      expect(page.screen.kind).toBe("connect");
    });

    it("not my number, without internet: the order stays, and they are told", async () => {
      answer(START, ok({ scan: SCAN, state: "early" }));
      answer(LOOK, ok({ ...direct }));
      answer(SAY, { status: 503 });
      await open();
      await tap("not-mine");
      expect(page.screen.kind).toBe("order");
      expect(document.getElementById("announce-assertive")?.textContent).not.toBe("");
    });

    it("scanned too long ago: they type their number", async () => {
      answer(START, ok({ scan: SCAN, state: "early" }));
      answer(LOOK, ok({ ...direct }));
      answer(SAY, { status: 410 });
      await open();
      await tap("not-mine");
      expect(page.screen.kind).toBe("connect");
    });

    it("ready at that moment: it stays and rings; an order they confirmed has no such link", async () => {
      answer(START, ok({ scan: SCAN, state: "early" }));
      answer(LOOK, ok({ ...direct }));
      answer(SAY, ok({ ...direct, order: view({ status: "READY" }) }));
      await open();
      await tap("not-mine");
      expect(text()).toContain("Your order is ready!");
      page.stop();
      store.clear();
      answer(START, ok({ scan: SCAN, state: "early" }));
      answer(LOOK, ok({ state: "order", number: "034" }));
      answer(SAY, ok(following));
      await open();
      expect(text()).toContain("Is this your order?");
      await tap("mine");
      expect(page.screen.kind).toBe("order");
      expect(root.querySelector('[data-action="not-mine"]')).toBeNull();
    });
  });

  it("never takes the form away while a number is typed", async () => {
    answer(START, ok({ scan: SCAN, state: "early" }));
    answer(LOOK, ok({ state: "type" }));
    answer(LOOK, ok({ state: "order", number: "035" }));
    await open();
    (root.querySelector("#number") as HTMLInputElement).value = "3";
    await vi.advanceTimersByTimeAsync(3_100);
    expect(page.screen.kind).toBe("connect");
  });

  it("an older server, or none: the number form as always", async () => {
    answer(START, { status: 404 });
    await open();
    expect(page.screen).toMatchObject({ kind: "connect", error: null });
    page.stop();
    await open();
    await vi.advanceTimersByTimeAsync(3_100);
    expect(page.screen).toMatchObject({ kind: "connect", error: "generic" });
  });

  it("scanning again keeps the open order, and the finished one", async () => {
    const saved = () =>
      store.set("ordorago:order:demqr234", JSON.stringify({ token: TOKEN, at: now }));
    saved();
    answer(`GET /v1/public/orders/${TOKEN}`, ok(view()));
    await open();
    expect(page.screen.kind).toBe("order");
    expect(calls).not.toContain(START);
    page.stop();
    answer(`GET /v1/public/orders/${TOKEN}`, ok(view({ status: "COLLECTED" })));
    await open();
    expect(page.screen.kind).toBe("order");
    expect(calls).not.toContain(START);
  });

  it("after a finished order only a yes asks for a new number", async () => {
    store.set("ordorago:order:demqr234", JSON.stringify({ token: TOKEN, at: now }));
    answer(`GET /v1/public/orders/${TOKEN}`, ok(view({ status: "COLLECTED" })));
    await open();
    await tap("add");
    expect(calls).not.toContain(START);
    answer(START, ok({ scan: SCAN, state: "early" }));
    answer(LOOK, ok({ state: "early" }));
    await tap("new");
    expect(page.screen.kind).toBe("early");
  });

  it("shares a ticket, never the private token, and still rings behind it", async () => {
    answer(START, ok({ scan: SCAN, state: "early" }));
    answer(LOOK, ok({ state: "order", number: "034" }));
    answer(SAY, ok(following));
    answer(`POST /v1/public/orders/${TOKEN}/share`, ok({ ticket: "abcdefghjkmn" }));
    const shareLink = vi.fn(async () => true);
    await open({ shareLink });
    await tap("mine");
    await tap("share");
    expect(root.querySelector(".share-code")?.getAttribute("src")).toBe(
      "/qr/demqr234?s=abcdefghjkmn",
    );
    expect(root.innerHTML).not.toContain(TOKEN);
    await tap("send");
    expect(shareLink).toHaveBeenCalledWith(
      expect.stringMatching(/\/r\/demqr234\?s=abcdefghjkmn$/),
      "Kepykla",
    );
    lastStream().emit("order", view({ queuePosition: 0 }));
    expect(page.screen.kind).toBe("share");
    lastStream().emit("order", view({ status: "READY" }));
    await flush();
    expect(text()).toContain("Your order is ready!");
    expect(chime.play).toHaveBeenCalled();
  });

  it("a numbered paper ticket opens its own number", async () => {
    answer("POST /v1/public/branches/demqr234/connect", ok({ token: TOKEN, order: view() }));
    await open({ number: "034" });
    expect(page.screen.kind).toBe("order");
    expect(calls).not.toContain(START);
  });
});

// ---------------------------------------------------------------- only inside (decision 72)

describe("a photo of the code, at home (decision 72)", () => {
  const SCAN = "23456789abcd";
  const START = "POST /v1/public/branches/demqr234/scan";
  const LOOK = `GET /v1/public/scans/${SCAN}`;
  const SAY = `POST /v1/public/scans/${SCAN}`;
  const ok = (body: unknown) => ({ status: 200, body });
  const following = { state: "following", token: TOKEN, order: view() };
  const HERE = { lat: 54.68916, lng: 25.2798, accuracy: 20 };
  const phone = (granted = false) => ({
    granted: vi.fn(async () => granted),
    here: vi.fn(async (_again: boolean) => HERE),
  });
  let page: ReturnType<typeof startCustomerPage>;
  const open = async (near: boolean, extra: Partial<Env> = {}) => {
    page = startCustomerPage(
      root,
      { ...config, branch: { ...config.branch, scan: true, ...(near ? { near } : {}) } },
      { ...env(), ...extra },
    );
    await flush();
  };
  const tap = async (action: string) => {
    (root.querySelector(`[data-action="${action}"]`) as HTMLElement).click();
    await flush();
  };
  const type = async (number: string) => {
    (root.querySelector("#number") as HTMLInputElement).value = number;
    root
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flush();
  };
  const heading = () => root.querySelector("h1")?.textContent ?? "";
  afterEach(() => page.stop());

  it("says why before the phone asks, then opens the order", async () => {
    const place = phone();
    answer(START, ok({ scan: SCAN, state: "early" }));
    answer(LOOK, ok({ state: "order", number: "034" }));
    await open(true, { place });
    expect(heading()).toBe("Are you in the restaurant?");
    expect(place.here).not.toHaveBeenCalled();
    expect(calls).not.toContain(START);
    await tap("here");
    expect(heading()).toContain("034");
  });

  it("allowed before: no question at all", async () => {
    answer(START, ok({ scan: SCAN, state: "early" }));
    answer(LOOK, ok({ state: "order", number: "034" }));
    await open(true, { place: phone(true) });
    expect(heading()).toContain("034");
  });

  it("too far, or a phone that says no: what to do, and another try", async () => {
    const place = phone();
    answer(START, { status: 403, body: { code: "too_far" } }, ok({ scan: SCAN, state: "early" }));
    answer(LOOK, ok({ state: "order", number: "034" }));
    await open(true, { place });
    await tap("here");
    expect(place.here).toHaveBeenLastCalledWith(false);
    expect(heading()).toBe("You’re not in the restaurant");
    place.here.mockRejectedValueOnce(new Error("denied"));
    await tap("here");
    // A fresh answer, not the one the phone still remembers
    expect(place.here).toHaveBeenLastCalledWith(true);
    expect(heading()).toBe("We couldn’t see where you are");
    await tap("here");
    expect(heading()).toContain("034");
  });

  it("no location on this phone: it says what to do", async () => {
    await open(true, { place: null });
    await tap("here");
    expect(heading()).toBe("We couldn’t see where you are");
  });

  it("turned on a moment ago, page not told yet: it asks then", async () => {
    answer(START, { status: 403, body: { code: "place_needed" } });
    await open(false, { place: phone() });
    expect(heading()).toBe("Are you in the restaurant?");
  });

  it("a number not added yet waits, and opens by itself", async () => {
    answer(START, ok({ scan: SCAN, state: "early" }));
    answer(LOOK, ok({ state: "early" }));
    answer("POST /v1/public/branches/demqr234/connect", {
      status: 409,
      body: { code: "not_added" },
    });
    answer(SAY, ok({ state: "early" }));
    answer(LOOK, ok(following));
    await open(false);
    await tap("type");
    await type("34");
    expect(heading()).toBe("34 isn’t added yet");
    await vi.advanceTimersByTimeAsync(3_100);
    await flush();
    expect(page.screen.kind).toBe("order");
    expect(lastStream().url).toContain(TOKEN);
  });

  it.each([
    ["a typed number", 403, "restaurant_paused"],
    ["a number that needed the scan", 409, "not_added"],
  ])("%s at a paused restaurant: says so once, and asks no more", async (_what, status, code) => {
    answer(START, ok({ scan: SCAN, state: "early" }));
    answer(LOOK, ok({ state: "early" }));
    answer("POST /v1/public/branches/demqr234/connect", { status, body: { code } });
    answer(SAY, { status: 403, body: { code: "restaurant_paused" } });
    await open(false);
    await tap("type");
    await type("34");
    expect(page.screen).toMatchObject({ kind: "connect", number: "34", error: "paused" });
    expect(calls.filter((c) => c === START)).toHaveLength(1);
  });

  it("typed long after the scan: a new one is asked for, and the number is kept", async () => {
    const place = phone();
    const started = ok({ scan: SCAN, state: "early" });
    answer(START, started, started);
    answer(LOOK, ok({ state: "type" }));
    answer("POST /v1/public/branches/demqr234/connect", {
      status: 403,
      body: { code: "place_needed" },
    });
    answer(SAY, { status: 410, body: { code: "scan_expired" } }, ok(following));
    await open(true, { place });
    await tap("here");
    await type("34");
    expect(heading()).toBe("Are you in the restaurant?");
    await tap("here");
    expect(page.screen.kind).toBe("order");
  });

  it("a number that can't exist goes back to the form", async () => {
    answer(START, ok({ scan: SCAN, state: "early" }));
    answer(LOOK, ok({ state: "type" }));
    answer("POST /v1/public/branches/demqr234/connect", { status: 409, body: {} });
    answer(SAY, { status: 400, body: {} });
    await open(false);
    await type("9999");
    expect(page.screen).toMatchObject({ kind: "connect", number: "9999", error: "format" });
  });
});

describe("several orders at the same counter", () => {
  const SECOND = "ZyXwVuTsRqPoNmLkJiHgFe";
  const ORDERS = "ordorago:others:demqr234";
  const tap = (selector: string) => (root.querySelector(selector) as HTMLElement).click();
  const streamOf = (token: string) =>
    FakeEventSource.all.filter((s) => s.url.includes(token) && !s.closed).at(-1) as FakeEventSource;
  const screenNumber = () => root.querySelector(".big, .ready-number")?.textContent;

  /** 034 waits, then 035 is added: 035 is on the screen. */
  async function two() {
    await connected();
    tap('[data-action="add"]');
    tap('[data-action="new"]');
    answer("POST /v1/public/branches/demqr234/connect", {
      status: 201,
      body: { token: SECOND, order: view({ number: "035" }) },
    });
    (root.querySelector("#number") as HTMLInputElement).value = "35";
    root
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flush();
  }

  it("a second order keeps the first; the round button shows both", async () => {
    await two();
    expect(screenNumber()).toContain("035");
    expect(JSON.parse(store.get(ORDERS) ?? "[]")).toEqual([{ token: TOKEN, at: now }]);
    tap('[data-action="home"]');
    expect(root.querySelectorAll(".line")).toHaveLength(2);
    tap('.line[data-number="034"]');
    expect(screenNumber()).toContain("034");
    expect(store.get("ordorago:order:demqr234")).toContain(TOKEN);
    expect(store.get(ORDERS)).toContain(SECOND);
  });

  it("the other order becomes ready: it takes the screen and rings", async () => {
    await two();
    streamOf(TOKEN).emit("order", view({ status: "READY", queuePosition: null }));
    await flush();
    expect(root.querySelector(".ready-number")?.textContent).toContain("034");
    expect(chime.play).toHaveBeenCalled();
    expect(announced("assertive")).toContain("034");
  });

  it("two ready at once: the first keeps the screen, and one I'm coming answers both", async () => {
    await two();
    streamOf(SECOND).emit("order", view({ number: "035", status: "READY" }));
    await flush();
    streamOf(TOKEN).emit("order", view({ status: "READY" }));
    await flush();
    expect(root.querySelector(".ready-number")?.textContent).toContain("035");
    answer(`POST /v1/public/orders/${SECOND}/acknowledge`, {
      status: 200,
      body: view({ number: "035", status: "READY", acknowledged: true }),
    });
    answer(`POST /v1/public/orders/${TOKEN}/acknowledge`, { status: 200, body: view() });
    tap('[data-action="coming"]');
    await flush();
    expect(calls).toContain(`POST /v1/public/orders/${TOKEN}/acknowledge`);
    expect(root.querySelector('[data-action="coming"]')).toBeNull();
  });

  it("collected, Not now, then back to the order that is still open", async () => {
    await two();
    streamOf(SECOND).emit("order", view({ number: "035", status: "COLLECTED" }));
    await flush();
    expect(root.querySelector(".others")?.textContent).toContain("034");
    tap('[data-action="later"]');
    expect(text()).toContain("Thank you!");
    tap('[data-action="home"]');
    expect(screenNumber()).toContain("034");
    // Hidden, and gone from the phone once staff can no longer take it back
    expect(store.get(ORDERS)).toContain(SECOND);
    now += 3 * 60_000;
    await vi.advanceTimersByTimeAsync(25_000);
    expect(store.has(ORDERS)).toBe(false);
  });

  it("a collected order staff take back comes back, even after Not now", async () => {
    await two();
    streamOf(SECOND).emit("order", view({ number: "035", status: "COLLECTED" }));
    await flush();
    tap('[data-action="later"]');
    tap('[data-action="home"]');
    streamOf(SECOND).emit("order", view({ number: "035", status: "READY" }));
    await flush();
    expect(root.querySelector(".ready-number")?.textContent).toContain("035");
  });

  it("opened again: every open order; a finished one is hidden, then gone", async () => {
    store.set("ordorago:order:demqr234", JSON.stringify({ token: TOKEN, at: now }));
    const third = "CcCcCcCcCcCcCcCcCcCcCc";
    store.set(
      ORDERS,
      JSON.stringify([
        { token: SECOND, at: now },
        { token: third, at: now },
        { token: "../../x", at: now },
        { token: "DdDdDdDdDdDdDdDdDdDdDd", at: now - 25 * 3600_000 },
      ]),
    );
    answer(`GET /v1/public/orders/${TOKEN}`, { status: 200, body: view() });
    answer(`GET /v1/public/orders/${SECOND}`, { status: 200, body: view({ number: "035" }) });
    answer(`GET /v1/public/orders/${third}`, {
      status: 200,
      body: view({ number: "030", status: "COLLECTED" }),
    });
    start();
    await flush();
    expect([...root.querySelectorAll(".line strong")].map((n) => n.textContent)).toEqual([
      "034",
      "035",
    ]);
    // Older than a day: not kept at all
    expect(store.get(ORDERS)).not.toContain("DdDd");
    expect(calls).toHaveLength(3);
    // Staff can still take the third back for two minutes
    now += 3 * 60_000;
    answer(`GET /v1/public/orders/${TOKEN}`, { status: 200, body: view() });
    answer(`GET /v1/public/orders/${SECOND}`, { status: 200, body: view({ number: "035" }) });
    await vi.advanceTimersByTimeAsync(7_000);
    expect(store.get(ORDERS)).not.toContain(third);
  });

  // ---- the findings of the security review
  const NEW = "NnNnNnNnNnNnNnNnNnNnNn";
  /** Adds one more order by its number; its answer can come late. */
  function add(number: string, reply: Answer) {
    tap('[data-action="add"]');
    tap('[data-action="new"]');
    answer("POST /v1/public/branches/demqr234/connect", reply);
    (root.querySelector("#number") as HTMLInputElement).value = number;
    root
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  }

  it("a new order's late answer never silences the one that rings", async () => {
    await connected();
    let late: (a: { status: number; body: unknown }) => void = () => undefined;
    add("36", new Promise((resolve) => (late = resolve)));
    await flush();
    streamOf(TOKEN).emit("order", view({ status: "READY" }));
    await flush();
    late({ status: 201, body: { token: NEW, order: view({ number: "036" }) } });
    await flush();
    expect(root.querySelector(".ready-number")?.textContent).toContain("034");
    chime.play.mockClear();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(chime.play).toHaveBeenCalled();
    expect(store.get(ORDERS)).toContain(NEW);
    expect(streamOf(NEW)).toBeDefined();
  });

  it("ready while another one rang: it gets its turn when that one is over", async () => {
    for (const next of ["COLLECTED", "WAITING"] as const) {
      await two();
      streamOf(SECOND).emit("order", view({ number: "035", status: "READY" }));
      await flush();
      streamOf(TOKEN).emit("order", view({ status: "READY" }));
      await flush();
      chime.play.mockClear();
      streamOf(SECOND).emit("order", view({ number: "035", status: next }));
      await flush();
      expect(root.querySelector(".ready-number")?.textContent).toContain("034");
      expect(chime.play).toHaveBeenCalled();
      for (const page of pages.splice(0)) page.stop();
      store.clear();
      FakeEventSource.all = [];
    }
  });

  it("the next order's button works while the answer for the first is on its way", async () => {
    await two();
    streamOf(SECOND).emit("order", view({ number: "035", status: "READY" }));
    await flush();
    answer(`POST /v1/public/orders/${SECOND}/acknowledge`, new Promise(() => undefined));
    tap('[data-action="coming"]');
    streamOf(SECOND).emit("order", view({ number: "035", status: "COLLECTED" }));
    streamOf(TOKEN).emit("order", view({ status: "READY" }));
    await flush();
    const button = root.querySelector('[data-action="coming"]') as HTMLButtonElement;
    expect(root.querySelector(".ready-number")?.textContent).toContain("034");
    expect(button.disabled || button.getAttribute("aria-disabled") === "true").toBe(false);
  });

  it("another order's old answer never undoes that it was collected", async () => {
    await two();
    streamOf(SECOND).emit("order", view({ number: "035", status: "READY" }));
    await flush();
    streamOf(TOKEN).emit("order", view({ status: "READY" }));
    await flush();
    answer(`POST /v1/public/orders/${SECOND}/acknowledge`, {
      status: 200,
      body: view({ number: "035", status: "READY", acknowledged: true }),
    });
    let reply: (r: { status: number; body: unknown }) => void = () => undefined;
    answer(`POST /v1/public/orders/${TOKEN}/acknowledge`, new Promise((r) => (reply = r)));
    tap('[data-action="coming"]');
    await flush();
    streamOf(TOKEN).emit("order", view({ status: "COLLECTED" }));
    await flush();
    reply({ status: 200, body: view({ status: "READY", acknowledged: true }) });
    await flush();
    // Nothing else is open: no way "back to your orders"
    expect(root.querySelector('[data-action="home"]')).toBeNull();
  });

  it("one I'm coming the counter didn't hear is asked again, never shown as sent", async () => {
    await two();
    streamOf(SECOND).emit("order", view({ number: "035", status: "READY" }));
    await flush();
    streamOf(TOKEN).emit("order", view({ status: "READY" }));
    await flush();
    answer(`POST /v1/public/orders/${SECOND}/acknowledge`, {
      status: 200,
      body: view({ number: "035", status: "READY", acknowledged: true }),
    });
    answer(`POST /v1/public/orders/${TOKEN}/acknowledge`, { status: 429 });
    tap('[data-action="coming"]');
    await flush();
    expect(root.querySelector(".ready-number")?.textContent).toContain("034");
    expect(root.querySelector('[data-action="coming"]')).not.toBeNull();
  });

  it("another tab's orders are never written over", async () => {
    await connected();
    // The other tab: its own order on the screen, one more put aside
    store.set("ordorago:order:demqr234", JSON.stringify({ token: SECOND, at: now }));
    store.set(ORDERS, JSON.stringify([{ token: NEW, at: now }]));
    tap('[data-action="change"]');
    await flush();
    expect(store.get("ordorago:order:demqr234")).toContain(SECOND);
    expect(store.get(ORDERS)).toContain(NEW);
  });

  it("a stream that never says anything: the order is asked for within 20 seconds", async () => {
    await two();
    now += 13_000;
    answer(`GET /v1/public/orders/${TOKEN}`, { status: 200, body: view({ status: "READY" }) });
    await vi.advanceTimersByTimeAsync(18_000);
    await flush();
    expect(root.querySelector(".ready-number")?.textContent).toContain("034");
  });

  it("the same order twice is one order", async () => {
    await two();
    tap('[data-action="add"]');
    tap('[data-action="new"]');
    answer("POST /v1/public/branches/demqr234/connect", {
      status: 201,
      body: { token: "EeEeEeEeEeEeEeEeEeEeEe", order: view() },
    });
    (root.querySelector("#number") as HTMLInputElement).value = "34";
    root
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flush();
    tap('[data-action="home"]');
    expect(root.querySelectorAll(".line")).toHaveLength(2);
    expect(store.get(ORDERS)).not.toContain(TOKEN);
  });

  it("an answer for the order before never lands on the one now on the screen", async () => {
    await two();
    let late: (a: { status: number; body: unknown }) => void = () => undefined;
    answer(
      `GET /v1/public/orders/${SECOND}`,
      new Promise<{ status: number; body: unknown }>((resolve) => (late = resolve)),
    );
    document.dispatchEvent(new Event("visibilitychange"));
    tap('[data-action="home"]');
    tap('.line[data-number="034"]');
    late({ status: 200, body: view({ number: "035", status: "CANCELLED" }) });
    await flush();
    expect(screenNumber()).toContain("034");
  });

  it("the last one collected while they are asked about a new one: No leads to its end", async () => {
    await two();
    tap('[data-action="home"]');
    streamOf(SECOND).emit("order", view({ number: "035", status: "CANCELLED" }));
    await flush();
    tap('[data-action="home"]');
    await flush();
    tap('[data-action="add"]');
    expect(root.querySelector("h1")?.textContent).toBe("Start a new order?");
    streamOf(TOKEN).emit("order", view({ status: "COLLECTED" }));
    await flush();
    expect(text()).toContain("#034 collected");
  });
});
