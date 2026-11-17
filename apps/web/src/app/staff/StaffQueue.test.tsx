import { fireEvent, screen, waitFor, within } from "@testing-library/react";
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
      "/staff/setup",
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

  it("shows the three columns from the live queue, with no accessibility violations", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const calls = fakeApi([
      order({ number: "043" }),
      order({ number: "038", recalled: true }),
      order({ number: "036", status: "READY", readyAt: new Date().toISOString() }),
      order({ number: "034", status: "READY", onTheWay: true, readyAt: new Date().toISOString() }),
    ]);
    const { container } = renderWithIntl(<StaffQueue locales={["en"]} />);
    const waiting = await screen.findByRole("region", { name: /Waiting/ });
    await within(waiting).findByRole("article", { name: "Order 043" });
    expect(within(waiting).getByText("Recalled")).toBeTruthy();
    expect(within(waiting).getAllByText("Waiting 4 min")).toHaveLength(2);
    const ready = screen.getByRole("region", { name: /^Ready/ });
    expect(within(ready).getByRole("article", { name: "Order 036, ready" })).toBeTruthy();
    const coming = screen.getByRole("region", { name: /On the way/ });
    expect(
      within(coming).getByRole("article", { name: "Order 034, customer on the way" }),
    ).toBeTruthy();
    expect(screen.getByText("Live")).toBeTruthy();
    // The key travels in a header, never a cookie
    const stream = calls.find((c) => c.path.endsWith("/stream"));
    expect(stream?.headers.authorization).toBe(`Device ${KEY}`);
    expect((await axe(container)).violations).toEqual([]);
  });

  it("READY on a card: the server's window shows on the card with Undo", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const waiting = order({ number: "043" });
    const calls = fakeApi([waiting], {
      "POST /v1/orders/id-043/ready": () => ({
        ...waiting,
        readyPendingUntil: new Date(Date.now() + 3_000).toISOString(),
      }),
      "POST /v1/orders/id-043/undo": () => waiting,
    });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    const card = await screen.findByRole("article", { name: "Order 043" });
    fireEvent.click(within(card).getByRole("button", { name: "READY" }));
    const pending = await screen.findByRole("article", {
      name: /Order 043, READY in [123] seconds/,
    });
    fireEvent.click(within(pending).getByRole("button", { name: "Undo" }));
    await screen.findByRole("article", { name: "Order 043" });
    expect(calls.filter((c) => c.method === "POST").map((c) => c.path)).toEqual([
      "/v1/orders/id-043/ready",
      "/v1/orders/id-043/undo",
    ]);
    expect(screen.getByText("043: READY undone.")).toBeTruthy();
  });

  it("keypad: 34 then READY opens the order with the 3-second window", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const calls = fakeApi([], {
      [`POST /v1/branches/${BRANCH}/orders`]: () =>
        order({ number: "034", readyPendingUntil: new Date(Date.now() + 3_000).toISOString() }),
    });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByText("Live");
    const keypad = screen.getByRole("complementary", { name: "Order number" });
    const submit = within(keypad).getByRole("button", { name: "READY" });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(keypad).getByRole("button", { name: "3" }));
    fireEvent.click(within(keypad).getByRole("button", { name: "4" }));
    expect(within(keypad).getByText("34")).toBeTruthy();
    fireEvent.click(submit);
    await screen.findByRole("article", { name: /Order 034, READY in/ });
    const create = calls.find((c) => c.method === "POST");
    expect(create?.body).toEqual({ number: "034", ready: true });
    expect(within(keypad).getByText("Type the number")).toBeTruthy();
  });

  it("keypad: a number outside the format is refused with words, and nothing is sent", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const calls = fakeApi([]);
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByText("Live");
    const keypad = screen.getByRole("complementary", { name: "Order number" });
    fireEvent.click(within(keypad).getByRole("button", { name: "0" }));
    expect(within(keypad).getByRole("alert").textContent).toBe("Numbers here go from 1 to 999.");
    expect(
      (within(keypad).getByRole("button", { name: "READY" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("keypad: an order already ready turns the button into Collected, with its undo bar", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const ready = order({ number: "036", status: "READY", readyAt: new Date().toISOString() });
    fakeApi([ready], {
      "POST /v1/orders/id-036/collected": () => ({ ...ready, status: "COLLECTED" }),
      "POST /v1/orders/id-036/undo": () => ready,
    });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByRole("article", { name: "Order 036, ready" });
    const keypad = screen.getByRole("complementary", { name: "Order number" });
    for (const d of ["3", "6"]) fireEvent.click(within(keypad).getByRole("button", { name: d }));
    expect(within(keypad).getByText("036 is already ready, since 0 min.")).toBeTruthy();
    fireEvent.click(within(keypad).getByRole("button", { name: "Collected" }));
    await screen.findByText("036 collected");
    await waitFor(() =>
      expect(screen.queryByRole("article", { name: "Order 036, ready" })).toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await screen.findByRole("article", { name: "Order 036, ready" });
  });

  it("an action the server refuses says so in words", async () => {
    window.localStorage.setItem("ordorago:device-key", KEY);
    const ready = order({ number: "036", status: "READY", readyAt: new Date().toISOString() });
    fakeApi([ready]);
    renderWithIntl(<StaffQueue locales={["en"]} />);
    const card = await screen.findByRole("article", { name: "Order 036, ready" });
    fireEvent.click(within(card).getByRole("button", { name: "Not ready yet" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/didn't go through/);
  });
});
