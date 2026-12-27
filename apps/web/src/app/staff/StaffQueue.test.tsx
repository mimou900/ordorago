import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "../../../test/render";
import type { StaffOrder } from "@/staff/queue";
import { StaffQueue } from "./StaffQueue";

const KEY = "k".repeat(43);
const BRANCH = "b0000000-0000-4000-8000-000000000001";

const info = {
  device: { id: "d1", name: "Front counter", mode: "queue" },
  branch: {
    id: BRANCH,
    name: "Vilnius Old Town",
    pickupText: "",
    settings: { numberFormat: { kind: "range", min: 1, max: 999 }, languages: ["lt", "en"] },
  },
};

function order(over: Partial<StaffOrder> & { number: string }): StaffOrder {
  return {
    id: `id-${over.number}`,
    status: "WAITING",
    createdAt: new Date(Date.now() - 4 * 60_000).toISOString(),
    readyPendingUntil: null,
    readyAt: null,
    acknowledgedAt: null,
    collectedAt: null,
    onTheWay: false,
    recalled: false,
    closedAt: null,
    ...over,
  };
}

/** The API as the tablet sees it: device info, a stream that sends the queue, and actions. */
function fakeApi(queue: StaffOrder[], actions: Record<string, (body: unknown) => unknown> = {}) {
  const calls: { method: string; path: string; headers: Record<string, string>; body: unknown }[] =
    [];
  const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname;
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, headers: init.headers as Record<string, string>, body });
    if (path === "/v1/device") return Response.json(info);
    if (path.endsWith("/stream")) {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            new TextEncoder().encode(
              `event: queue\ndata: ${JSON.stringify({ orders: queue })}\n\n`,
            ),
          );
          // Stays open, like the real stream
        },
      });
      return new Response(stream, { status: 200 });
    }
    const handler = actions[`${method} ${path}`];
    if (handler) return Response.json(handler(body));
    return Response.json({ code: "not_found", message: "" }, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

beforeEach(() => {
  window.localStorage.clear();
  // The practice has its own test
  window.localStorage.setItem("ordorago:staff-practice", "1");
  window.matchMedia ??= (() => ({ matches: false })) as unknown as typeof window.matchMedia;
});
afterEach(() => vi.unstubAllGlobals());

describe("staff queue", () => {
  it("without a key, says the tablet isn't set up and links to setup", async () => {
    renderWithIntl(<StaffQueue locales={["en"]} />);
    expect(await screen.findByRole("heading", { name: "This tablet isn't set up" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Set up this tablet" }).getAttribute("href")).toBe(
      "/tablet",
    );
  });

  it("a revoked key: forgets it and says the tablet was signed out", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ code: "unauthorized", message: "" }, { status: 401 })),
    );
    renderWithIntl(<StaffQueue locales={["en"]} />);
    expect(await screen.findByRole("heading", { name: "This tablet was signed out" })).toBeTruthy();
    expect(window.localStorage.getItem("ordorago:device-key")).toBeNull();
  });

  const region = (name: RegExp) => screen.getByRole("region", { name });
  const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
  /** Any number, on the screen's own keys. */
  const type = (value: string) => {
    press("Other number");
    const pad = screen.getByRole("dialog", { name: "Other number" });
    for (const d of value) fireEvent.click(within(pad).getByRole("button", { name: d }));
    return within(pad);
  };
  const pendingFrom = (o: StaffOrder) => ({
    ...o,
    readyPendingUntil: new Date(Date.now() + 3_000).toISOString(),
  });
  const now = () => new Date().toISOString();

  it("shows what is being prepared and what is ready, with no accessibility violations", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const calls = fakeApi([
      order({ number: "043" }),
      order({ number: "038", recalled: true }),
      order({ number: "036", status: "READY", readyAt: now() }),
      order({ number: "034", status: "READY", onTheWay: true, readyAt: now() }),
    ]);
    const { container } = renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByRole("button", { name: "Order 043, 4 min. Mark ready" });
    const preparing = within(region(/^Preparing 2/));
    expect(
      preparing.getByRole("button", { name: "Order 038, taken back, 4 min. Mark ready" }),
    ).toBeTruthy();
    const ready = within(region(/^Ready 2/));
    expect(ready.getByRole("button", { name: "Order 036, ready. Mark collected" })).toBeTruthy();
    expect(
      ready.getByRole("button", {
        name: "Order 034, ready, customer on the way. Mark collected",
      }),
    ).toBeTruthy();
    expect(screen.getByText("Live")).toBeTruthy();
    // The key travels in a header, never a cookie
    const stream = calls.find((c) => c.path.endsWith("/stream"));
    expect(stream?.headers.authorization).toBe(`Device ${KEY}`);
    expect((await axe(container)).violations).toEqual([]);
  });

  it("stays Live while the server swaps its stream, and says so only if it stays away", async () => {
    vi.useFakeTimers();
    try {
      window.localStorage.setItem("ordorago:device-key", KEY);
      const streams: { queue: () => void; end: () => void }[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          if (url.endsWith("/v1/device")) return Response.json(info);
          return new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                streams.push({
                  queue: () =>
                    controller.enqueue(
                      new TextEncoder().encode('event: queue\ndata: {"orders":[]}\n\n'),
                    ),
                  end: () => controller.close(),
                });
              },
            }),
          );
        }),
      );
      const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
      renderWithIntl(<StaffQueue locales={["en"]} />);
      await wait(10);
      streams[0]?.queue();
      await wait(20_000);
      expect(screen.getByText("Live")).toBeTruthy();

      // The routine end: the next stream is asked for at once, and nobody notices
      streams[0]?.end();
      await wait(500);
      expect(streams).toHaveLength(2);
      expect(screen.getByText("Live")).toBeTruthy();
      streams[1]?.queue();
      await wait(20_000);
      expect(screen.getByText("Live")).toBeTruthy();

      // This time the next one says nothing
      streams[1]?.end();
      await wait(2_100);
      expect(screen.getByText("Reconnecting")).toBeTruthy();
      streams[2]?.queue();
      await wait(10);
      expect(screen.getByText("Live")).toBeTruthy();

      // One that ends at once is trouble, not routine: it backs off
      streams[2]?.end();
      await wait(10);
      expect(screen.getByText("Reconnecting")).toBeTruthy();
      expect(streams).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("one tap on a number is READY; the same place then undoes it", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const waiting = order({ number: "043" });
    const calls = fakeApi([waiting], {
      "POST /v1/orders/id-043/ready": () => pendingFrom(waiting),
      "POST /v1/orders/id-043/undo": () => waiting,
    });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    const tile = await screen.findByRole("button", { name: /^Order 043/ });
    fireEvent.click(tile);
    const undo = await screen.findByRole("button", { name: "Order 043, about to be ready. Undo" });
    expect(undo).toBe(tile);
    fireEvent.click(undo);
    await screen.findByRole("button", { name: "Order 043, 4 min. Mark ready" });
    expect(calls.filter((c) => c.method === "POST").map((c) => c.path)).toEqual([
      "/v1/orders/id-043/ready",
      "/v1/orders/id-043/undo",
    ]);
    expect(screen.getByText("043 Back to preparing")).toBeTruthy();
  });

  it("the oldest late orders stand out, at most four", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    fakeApi([20, 18, 16, 14, 12, 3].map((m, i) => order({ number: `10${i}`, createdAt: at(m) })));
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByRole("button", { name: /^Order 100/ });
    const late = [...document.querySelectorAll('[data-state="late"]')];
    expect(late.map((el) => el.getAttribute("data-order-id"))).toEqual([
      "id-100",
      "id-101",
      "id-102",
      "id-103",
    ]);
  });

  it("an order that leaves keeps its place empty until a quiet moment", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const ready = ["036", "037"].map((number, i) =>
      order({ number, status: "READY", readyAt: new Date(Date.now() + i).toISOString() }),
    );
    fakeApi(ready, {
      "POST /v1/orders/id-036/collected": () => ({ ...ready[0], status: "COLLECTED" }),
    });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Order 036/ }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Order 036/ })).toBeNull());
    const places = () => region(/^Ready/).querySelectorAll("li").length;
    expect(places()).toBe(2);
    await waitFor(() => expect(places()).toBe(1), { timeout: 4_000 });
  });

  it("the line says what a tap did, and its Undo works like the number's", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const waiting = order({ number: "043" });
    const calls = fakeApi([waiting], {
      "POST /v1/orders/id-043/ready": () => pendingFrom(waiting),
      "POST /v1/orders/id-043/undo": () => waiting,
    });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    // Nothing happened yet: the line says what to do
    expect(await screen.findByText(/^Tap a number when its food is ready/)).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /^Order 043/ }));
    await screen.findByText("043 The customer’s phone will ring");
    press("Undo");
    await screen.findByRole("button", { name: "Order 043, 4 min. Mark ready" });
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(2);
  });

  it("Other number: 34 is a new order; 77 can be ready at once, with its 3 seconds", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const calls = fakeApi([], {
      [`POST /v1/branches/${BRANCH}/orders`]: (body) => {
        const sent = body as { number: string; ready?: boolean };
        const made = order({ number: sent.number });
        return sent.ready ? pendingFrom(made) : made;
      },
    });
    const { container } = renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByText("Live");
    expect(screen.getByText("No orders")).toBeTruthy();
    let pad = type("34");
    expect(pad.getByText("New order")).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
    fireEvent.click(pad.getByRole("button", { name: "+ New order 034" }));
    await screen.findByRole("button", { name: /^Order 034, \d min/ });
    expect(screen.queryByRole("dialog")).toBeNull();
    pad = type("77");
    fireEvent.click(pad.getByRole("button", { name: "Food is ready" }));
    await screen.findByRole("button", { name: /^Order 077, about to be ready/ });
    expect(calls.filter((c) => c.method === "POST").map((c) => c.body)).toEqual([
      { number: "034" },
      { number: "077", ready: true },
    ]);
  });

  it("a computer's keyboard types too, and Enter presses the first button", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const calls = fakeApi([], {
      [`POST /v1/branches/${BRANCH}/orders`]: () => order({ number: "034" }),
    });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByText("Live");
    press("Other number");
    for (const key of ["3", "9", "Backspace", "4", "Enter"])
      fireEvent.keyDown(screen.getByRole("dialog"), { key });
    await screen.findByRole("button", { name: /^Order 034/ });
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ number: "034" });
  });

  it("+ New order opens the next number, and a nervous double tap opens only one", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const calls = fakeApi([order({ number: "043" })], {
      [`POST /v1/branches/${BRANCH}/orders`]: () => order({ number: "044" }),
    });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "+ New order 044" }));
    await screen.findByRole("button", { name: /^Order 044/ });
    press("+ New order 045");
    expect(calls.filter((c) => c.method === "POST").map((c) => c.body)).toEqual([
      { number: "044" },
    ]);
    expect(screen.getByText("044 Added")).toBeTruthy();
  });

  it("before the first order there is no next number: + New order asks for it", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    fakeApi([]);
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByText("Live");
    press("+ New order");
    expect(screen.getByRole("dialog", { name: "Other number" })).toBeTruthy();
    expect(screen.getByText("Type the order number")).toBeTruthy();
  });

  it("typing finds an open order and offers what can be done with it", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const waiting = order({ number: "043" });
    fakeApi([waiting], { "POST /v1/orders/id-043/ready": () => pendingFrom(waiting) });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByRole("button", { name: /^Order 043/ });
    const pad = type("43");
    expect(pad.getByText("Preparing, 4 min")).toBeTruthy();
    expect(pad.getByRole("button", { name: "Cancel this order" })).toBeTruthy();
    expect(pad.queryByRole("button", { name: /New order/ })).toBeNull();
    fireEvent.click(pad.getByRole("button", { name: "Food is ready" }));
    await screen.findByRole("button", { name: /^Order 043, about to be ready/ });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a number outside the format is refused with words, and nothing is sent", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const calls = fakeApi([]);
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByText("Live");
    const pad = type("0");
    expect(pad.getByRole("alert").textContent).toBe("Numbers here go from 1 to 999.");
    expect(pad.queryByRole("button", { name: /New order|Food is ready/ })).toBeNull();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("Given to customer: the order leaves, and the line can bring it back", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const ready = order({ number: "036", status: "READY", readyAt: now() });
    fakeApi([ready], {
      "POST /v1/orders/id-036/collected": () => ({ ...ready, status: "COLLECTED" }),
      "POST /v1/orders/id-036/undo": () => ready,
    });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByRole("button", { name: /^Order 036, ready/ });
    fireEvent.click(type("36").getByRole("button", { name: "Given to customer" }));
    await screen.findByText("036 Given to the customer");
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /^Order 036, ready/ })).toBeNull(),
    );
    press("Undo");
    await screen.findByRole("button", { name: /^Order 036, ready/ });
  });

  it("a ready order can go back to being prepared", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const ready = order({ number: "036", status: "READY", readyAt: now() });
    const calls = fakeApi([ready], {
      "POST /v1/orders/id-036/recall": () => order({ number: "036", recalled: true }),
    });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByRole("button", { name: /^Order 036, ready/ });
    fireEvent.click(type("36").getByRole("button", { name: "Not ready yet" }));
    await screen.findByRole("button", { name: /^Order 036, taken back/ });
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  const problem = (label: RegExp | string) => {
    press("Problem?");
    const what = within(screen.getByRole("dialog", { name: "What happened?" }));
    fireEvent.click(what.getByRole("button", { name: label }));
  };

  it("Problem? The food isn't ready yet: two taps, and the line says the phone says sorry", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const ready = order({ number: "036", status: "READY", readyAt: now(), scan: "confirmed" });
    const calls = fakeApi([ready, order({ number: "037" })], {
      "POST /v1/orders/id-036/recall": () =>
        order({ number: "036", recalled: true, scan: "confirmed" }),
    });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByRole("button", { name: /^Order 036, ready/ });
    press("Problem?");
    expect((await axe(screen.getByRole("dialog"))).violations).toEqual([]);
    press(/^The food isn’t ready yet/);
    const which = screen.getByRole("dialog", { name: "Which number isn’t ready?" });
    expect((await axe(which)).violations).toEqual([]);
    // Only what was announced can be taken back
    expect(within(which).queryByRole("button", { name: /037/ })).toBeNull();
    fireEvent.click(within(which).getByRole("button", { name: "Order 036, ready for 0 min" }));
    await screen.findByRole("button", { name: /^Order 036, taken back/ });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen.getAllByText("036 Back to preparing. The customer’s phone says sorry.").length,
    ).toBeGreaterThan(0);
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  it("without a phone, nobody is said to be told", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    fakeApi([order({ number: "036", status: "READY", readyAt: now(), scan: "waiting" })], {
      "POST /v1/orders/id-036/recall": () =>
        order({ number: "036", recalled: true, scan: "waiting" }),
    });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByText("Call out loud");
    problem(/^The food isn’t ready yet/);
    press("Order 036, ready for 0 min");
    expect((await screen.findAllByText("036 Back to preparing")).length).toBeGreaterThan(0);
  });

  it("Problem? The customer never came: the ready order says its minutes, then closes", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const readyAt = new Date(Date.now() - 12 * 60_000).toISOString();
    const ready = order({ number: "036", status: "READY", readyAt });
    const calls = fakeApi([ready], {
      "POST /v1/orders/id-036/not-collected": () => ({ ...ready, status: "EXPIRED" }),
    });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByRole("button", { name: "Order 036, ready for 12 min. Mark collected" });
    problem(/^The customer never came/);
    press("Order 036, ready for 12 min");
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Order 036/ })).toBeNull());
    expect(screen.getAllByText("036 Closed. The customer never came.").length).toBeGreaterThan(0);
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  it("nothing ready: those two problems can't be chosen, and the words say why", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    fakeApi([order({ number: "037" })]);
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByRole("button", { name: /^Order 037/ });
    press("Problem?");
    const early = screen.getByRole("button", { name: /^The food isn’t ready yet/ });
    expect(early).toHaveProperty("disabled", true);
    expect(early.textContent).toContain("No number is ready right now.");
  });

  it("a customer without a phone is said in words, not with a picture", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    fakeApi([
      order({ number: "036", status: "READY", readyAt: now(), scan: "waiting" }),
      order({ number: "037", status: "READY", readyAt: now(), scan: "confirmed", onTheWay: true }),
    ]);
    renderWithIntl(<StaffQueue locales={["en"]} />);
    expect(await screen.findByText("Call out loud")).toBeTruthy();
    expect(screen.getByText("Coming")).toBeTruthy();
  });

  it("the header says everything in words; the language is a select", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    fakeApi([]);
    renderWithIntl(<StaffQueue locales={["lt", "fr", "en"]} />);
    await screen.findByText("Live");
    press("Sound: on");
    press("Sound: off");
    const select = screen.getByRole("combobox", { name: "Language" });
    expect(
      within(select)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Lietuvių", "Français", "English"]);
    screen.getByRole("button", { name: "Menu" }).focus();
    press("Menu");
    const menu = within(screen.getByRole("dialog", { name: "Menu" }));
    for (const name of ["How it works", "History", "Sound: on"])
      expect(menu.getByRole("button", { name })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement?.textContent).toBe("Menu");
  });

  it("the first time, the practice teaches the four taps and sends nothing", async () => {
    window.localStorage.removeItem("ordorago:staff-practice");
    window.localStorage.setItem("ordorago:device-key", KEY);
    const calls = fakeApi([order({ number: "501" })]);
    const { container } = renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByRole("dialog", { name: "How it works" });
    press("Start practice");
    // The real orders are not forgotten
    expect(await screen.findByText("1 order waiting")).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
    // Only the right number can be pressed
    expect(screen.getByRole("button", { name: /^Order 041/ })).toHaveProperty("disabled", true);
    press("+ New order 043");
    expect(screen.getByRole("button", { name: /^Order 042/ })).toHaveProperty("disabled", true);
    press(/^Order 041/);
    fireEvent.click(await screen.findByRole("button", { name: "Next" }, { timeout: 4_000 }));
    press("Undo");
    press(/^Order 041, ready/);
    await screen.findByRole("dialog", { name: "That’s all" });
    press("Start working");
    await screen.findByRole("button", { name: /^Order 501/ });
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    expect(window.localStorage.getItem("ordorago:staff-practice")).toBe("1");
  });

  it("an action the server refuses says so in words", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    fakeApi([order({ number: "036", status: "READY", readyAt: now() })]);
    renderWithIntl(<StaffQueue locales={["en"]} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Order 036, ready/ }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Not sent\. Tap again/);
    press("OK");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
