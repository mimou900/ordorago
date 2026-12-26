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
  const input = () => screen.getByRole("textbox", { name: "Find or add a number" });
  const type = (value: string) => fireEvent.change(input(), { target: { value } });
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
    const preparing = within(region(/^Being prepared 2/));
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
    expect(screen.getByText("043: READY undone.")).toBeTruthy();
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

  it("typing 34: Add opens it, READY opens it with the 3-second window", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const calls = fakeApi([], {
      [`POST /v1/branches/${BRANCH}/orders`]: (body) => {
        const sent = body as { number: string; ready?: boolean };
        const made = order({ number: sent.number });
        return sent.ready ? pendingFrom(made) : made;
      },
    });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByText("Live");
    type("34");
    // Enter presses the first button
    fireEvent.submit(input());
    await screen.findByRole("button", { name: /^Order 034, \d min/ });
    expect((input() as HTMLInputElement).value).toBe("");
    type("77");
    expect(screen.getByRole("button", { name: "Add 077" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "READY" }));
    await screen.findByRole("button", { name: /^Order 077, about to be ready/ });
    expect(calls.filter((c) => c.method === "POST").map((c) => c.body)).toEqual([
      { number: "034" },
      { number: "077", ready: true },
    ]);
  });

  it("with nothing typed, Add opens the next number", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const calls = fakeApi([order({ number: "043" })], {
      [`POST /v1/branches/${BRANCH}/orders`]: () => order({ number: "044" }),
    });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Add 044" }));
    await screen.findByRole("button", { name: /^Order 044/ });
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ number: "044" });
    expect(screen.getByText("044 added.")).toBeTruthy();
  });

  it("typing finds an open order and offers its next step", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const waiting = order({ number: "043" });
    fakeApi([waiting], { "POST /v1/orders/id-043/ready": () => pendingFrom(waiting) });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    const tile = await screen.findByRole("button", { name: /^Order 043/ });
    type("43");
    expect(tile.hasAttribute("data-found")).toBe(true);
    expect(screen.queryByRole("button", { name: /^Add/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "READY" }));
    await screen.findByRole("button", { name: /^Order 043, about to be ready/ });
    expect((input() as HTMLInputElement).value).toBe("");
  });

  it("a number outside the format is refused with words, and nothing is sent", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const calls = fakeApi([]);
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByText("Live");
    type("0");
    expect(screen.getByRole("alert").textContent).toBe("Numbers here go from 1 to 999.");
    expect(
      (screen.getByRole("button", { name: "Type the number" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.submit(input());
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("a ready order typed offers Collected, with its undo bar", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const ready = order({ number: "036", status: "READY", readyAt: now() });
    fakeApi([ready], {
      "POST /v1/orders/id-036/collected": () => ({ ...ready, status: "COLLECTED" }),
      "POST /v1/orders/id-036/undo": () => ready,
    });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByRole("button", { name: /^Order 036, ready/ });
    type("36");
    fireEvent.click(screen.getByRole("button", { name: "Collected" }));
    await screen.findByText("036 collected");
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /^Order 036, ready/ })).toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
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
    const mode = screen.getByRole("button", { name: "Cancel or take back an order" });
    fireEvent.click(mode);
    fireEvent.click(screen.getByRole("button", { name: "Order 036. Not ready yet" }));
    await screen.findByRole("button", { name: /^Order 036, taken back/ });
    expect(mode.getAttribute("aria-pressed")).toBe("false");
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  it("an action the server refuses says so in words", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    fakeApi([order({ number: "036", status: "READY", readyAt: now() })]);
    renderWithIntl(<StaffQueue locales={["en"]} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Order 036, ready/ }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/didn't go through/);
  });
});
