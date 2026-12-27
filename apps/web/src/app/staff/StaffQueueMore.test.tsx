// Task 17b on the staff queue: cancelling with a PIN (S4), taps saved offline (S3) and the
// phone layout with History (S6).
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
    settings: { numberFormat: { kind: "range", min: 1, max: 999 }, languages: ["en"] },
  },
};

function order(over: Partial<StaffOrder> & { number: string }): StaffOrder {
  return {
    id: `id-${over.number}`,
    status: "WAITING",
    createdAt: new Date(Date.now() - 60_000).toISOString(),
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

type Handler = (body: unknown) => Response | Promise<Response>;

function fakeApi(
  queue: StaffOrder[],
  actions: Record<string, Handler> = {},
  orderQr?: { screen: boolean; mode: "staff" | "auto"; number: string | null },
) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = new URL(url).pathname;
      const method = init.method ?? "GET";
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, path, body });
      if (path === "/v1/device") return Response.json(info);
      if (path.endsWith("/stream")) {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(
                `event: queue\ndata: ${JSON.stringify({ orders: queue })}\n\n` +
                  (orderQr ? `event: order-qr\ndata: ${JSON.stringify(orderQr)}\n\n` : ""),
              ),
            );
          },
        });
        return new Response(stream, { status: 200 });
      }
      const handler = actions[`${method} ${path}`];
      if (handler) return handler(body);
      return Response.json({ code: "not_found", message: "" }, { status: 404 });
    }),
  );
  return calls;
}

const offlineFetch: Handler = () => {
  throw new TypeError("Failed to fetch");
};

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("ordorago:device-key", KEY);
  window.localStorage.setItem("ordorago:staff-practice", "1");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function pressPin(dialog: HTMLElement, pin: string) {
  for (const d of pin) fireEvent.click(within(dialog).getByRole("button", { name: d }));
}

/** Types a number on the screen's own keys, after `opener`. */
function typeAfter(opener: string, value: string) {
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${opener}`) }));
  const pad = within(screen.getByRole("dialog", { name: opener }));
  for (const d of value) fireEvent.click(pad.getByRole("button", { name: d }));
  return pad;
}

/** Problem?, Cancel an order, its number, then "Cancel this order". */
function startCancel() {
  const problem = screen.getByRole("button", { name: "Problem?" });
  problem.focus();
  fireEvent.click(problem);
  const pad = typeAfter("Cancel an order", "43");
  expect(pad.queryByRole("button", { name: "Food is ready" })).toBeNull();
  fireEvent.click(pad.getByRole("button", { name: "Cancel this order" }));
}

describe("cancel with a staff PIN (S4)", () => {
  it("both dialog steps have no accessibility violations", async () => {
    // The dialog itself: the queue page around it has its own scan
    fakeApi([order({ number: "043" })]);
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByRole("button", { name: /^Order 043/ });
    startCancel();
    const pin = screen.getByRole("dialog", { name: "Enter your PIN" });
    expect((await axe(pin)).violations).toEqual([]);
    pressPin(pin, "4821");
    const reasons = await screen.findByRole("dialog", { name: "Cancel order 043?" });
    expect((await axe(reasons)).violations).toEqual([]);
  });

  it("The number, PIN, reason, Cancel order: sends the PIN and reason, then the order leaves", async () => {
    const waiting = order({ number: "043" });
    let sent: unknown;
    const calls = fakeApi([waiting], {
      "POST /v1/orders/id-043/cancel": (body) => {
        sent = body;
        return Response.json({ ...waiting, status: "CANCELLED" });
      },
    });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByRole("button", { name: /^Order 043/ });
    startCancel();
    const pinDialog = screen.getByRole("dialog", { name: "Enter your PIN" });
    expect(document.activeElement?.textContent).toBe("1");
    pressPin(pinDialog, "4821");
    const confirm = await screen.findByRole("dialog", { name: "Cancel order 043?" });
    // Focus starts on the safe choice
    expect(document.activeElement?.textContent).toBe("Keep the order");
    fireEvent.click(within(confirm).getByRole("radio", { name: "The kitchen is closed" }));
    fireEvent.click(within(confirm).getByRole("button", { name: "Cancel order" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(sent).toEqual({ confirmed: true, reason: "kitchen_closed", pin: "4821" });
    expect(screen.queryByRole("button", { name: /^Order 043/ })).toBeNull();
    expect(screen.getByText("043 Cancelled. The customer knows.")).toBeTruthy();
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  it("a wrong PIN goes back to the PIN with the tries left; locked says how long", async () => {
    const waiting = order({ number: "043" });
    const answers = [
      Response.json({ code: "pin_wrong", message: "", attemptsLeft: 3 }, { status: 403 }),
      Response.json({ code: "pin_locked", message: "", retryAfterSeconds: 290 }, { status: 429 }),
    ];
    fakeApi([waiting], { "POST /v1/orders/id-043/cancel": () => answers.shift() as Response });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByRole("button", { name: /^Order 043/ });
    startCancel();
    pressPin(screen.getByRole("dialog"), "1111");
    fireEvent.click(await screen.findByRole("button", { name: "Cancel order" }));
    const pinDialog = await screen.findByRole("dialog", { name: "Enter your PIN" });
    expect(within(pinDialog).getByRole("alert").textContent).toMatch(
      "That PIN isn't right. 3 tries left.",
    );
    pressPin(pinDialog, "2222");
    fireEvent.click(await screen.findByRole("button", { name: "Cancel order" }));
    const locked = await screen.findByRole("dialog", { name: "Enter your PIN" });
    await within(locked).findByText("Too many wrong PINs. Try again in 5 min.");
    expect((within(locked).getByRole("button", { name: "5" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("Close or Escape closes without cancelling and gives focus back", async () => {
    const calls = fakeApi([order({ number: "043" })]);
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByRole("button", { name: /^Order 043/ });
    startCancel();
    const opener = screen.getByRole("button", { name: "Problem?" });
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(opener));
    startCancel();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });
});

describe("offline taps (S3)", () => {
  it("a tap that can't reach the API is saved on the tablet, shown, and can be undone", async () => {
    fakeApi([order({ number: "043" })], { "POST /v1/orders/id-043/ready": offlineFetch });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Order 043/ }));
    const saved = await screen.findByRole("button", { name: /READY saved, sends when online/ });
    expect(screen.getByText("No internet. Keep working (1)")).toBeTruthy();
    expect(screen.getByText("043 Saved. Sent when the internet is back.")).toBeTruthy();
    // Saved on the device: a reload keeps it
    const stored = JSON.parse(window.localStorage.getItem("ordorago:staff-taps") ?? "[]");
    expect(stored).toMatchObject([
      { kind: "ready", number: "043", path: "/v1/orders/id-043/ready" },
    ]);
    // Cancelling needs the connection
    fireEvent.click(screen.getByRole("button", { name: "Problem?" }));
    expect(screen.getByRole("button", { name: /^Cancel an order/ })).toHaveProperty(
      "disabled",
      true,
    );
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(saved);
    await screen.findByRole("button", { name: "Order 043, 1 min. Mark ready" });
    expect(window.localStorage.getItem("ordorago:staff-taps")).toBeNull();
  });

  it("never came is not saved for later: sent late, it could close an order that is ready again", async () => {
    const readyAt = new Date().toISOString();
    fakeApi([order({ number: "043", status: "READY", readyAt })], {
      "POST /v1/orders/id-043/not-collected": offlineFetch,
    });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByRole("button", { name: /^Order 043, ready/ });
    const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
    click("Problem?");
    click(/^The customer never came/);
    click("Order 043, ready for 0 min");
    expect(await screen.findByText("Not sent. Tap again.")).toBeTruthy();
    expect(window.localStorage.getItem("ordorago:staff-taps")).toBeNull();
    // From here on the button itself says why
    click("Problem?");
    const never = screen.getByRole("button", { name: /^The customer never came/ });
    expect(never).toHaveProperty("disabled", true);
    expect(never.textContent).toContain("This needs the internet.");
  });

  it("new orders without internet show as saved, each with its own number", async () => {
    fakeApi([order({ number: "043" })], {
      [`POST /v1/branches/${BRANCH}/orders`]: offlineFetch,
    });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "+ New order 044" }));
    const saved = await screen.findByRole("button", { name: /^Order 044\. New order saved/ });
    expect(screen.getByRole("button", { name: "+ New order 045" })).toBeTruthy();
    // Taken back, its number is free again
    fireEvent.click(saved);
    expect(screen.queryByRole("button", { name: /^Order 044/ })).toBeNull();
    expect(screen.getByRole("button", { name: "+ New order 044" })).toBeTruthy();
  });

  it("saved taps are sent in order when the queue is live again", async () => {
    const waiting = order({ number: "043" });
    window.localStorage.setItem(
      "ordorago:staff-taps",
      JSON.stringify([
        {
          id: "t1",
          kind: "ready",
          orderId: waiting.id,
          number: "043",
          path: "/v1/orders/id-043/ready",
          at: 0,
        },
      ]),
    );
    const calls = fakeApi([waiting], {
      "POST /v1/orders/id-043/ready": () =>
        Response.json({
          ...waiting,
          readyPendingUntil: new Date(Date.now() + 3_000).toISOString(),
        }),
    });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByRole("button", { name: /^Order 043, about to be ready/ });
    expect(calls.filter((c) => c.method === "POST").map((c) => c.path)).toEqual([
      "/v1/orders/id-043/ready",
    ]);
    expect(window.localStorage.getItem("ordorago:staff-taps")).toBeNull();
  });
});

describe("History", () => {
  it("lists today's closed orders, with Undo while Collected can still be undone", async () => {
    const collected = order({
      number: "031",
      status: "COLLECTED",
      collectedAt: new Date().toISOString(),
      closedAt: new Date().toISOString(),
    });
    const cancelled = order({
      number: "029",
      status: "CANCELLED",
      closedAt: new Date(Date.now() - 600_000).toISOString(),
    });
    const neverCame = order({
      number: "027",
      status: "EXPIRED",
      readyAt: new Date(Date.now() - 1_800_000).toISOString(),
      closedAt: new Date(Date.now() - 900_000).toISOString(),
    });
    fakeApi([], {
      [`GET /v1/branches/${BRANCH}/orders/closed`]: () =>
        Response.json([collected, cancelled, neverCame]),
      "POST /v1/orders/id-031/undo": () =>
        Response.json({ ...collected, status: "READY", closedAt: null }),
    });
    renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByText("Live");
    fireEvent.click(screen.getByRole("button", { name: /History/ }));
    await screen.findByText("031");
    expect(screen.getByText(/^Given, /)).toBeTruthy();
    expect(screen.getByText(/^Cancelled, /)).toBeTruthy();
    expect(screen.getByText(/^Never collected, /)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Undo" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(screen.queryByText(/^Given, /)).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Back to orders" }));
    await screen.findByRole("button", { name: /^Order 031, ready/ });
  });
});

describe("the customer's order QR screen (decision 56)", () => {
  const type = (value: string) => typeAfter("Other number", value);
  const strip = () => screen.queryByRole("region", { name: /On the customer’s screen/ });
  const start = async (
    orderQr: { screen: boolean; mode: "staff" | "auto"; number: string | null },
    actions: Record<string, Handler> = {},
  ) => {
    const calls = fakeApi([order({ number: "043" })], actions, orderQr);
    const view = renderWithIntl(<StaffQueue locales={["en"]} />);
    await screen.findByRole("button", { name: /^Order 043/ });
    return { calls, view };
  };
  const PATH = `POST /v1/branches/${BRANCH}/order-qr`;

  it("without such a screen, nothing about it shows", async () => {
    await start({ screen: false, mode: "staff", number: null });
    type("34");
    expect(screen.queryByRole("button", { name: "Show QR code" })).toBeNull();
    expect(strip()).toBeNull();
  });

  it("staff type the number and show its code; Hide takes it away", async () => {
    const { calls, view } = await start(
      { screen: true, mode: "staff", number: null },
      {
        [PATH]: () => Response.json({ screen: true, mode: "staff", number: "034" }),
        [`${PATH}/hide`]: () => Response.json({ screen: true, mode: "staff", number: null }),
      },
    );
    expect(screen.queryByRole("button", { name: "Show QR code" })).toBeNull();
    type("34");
    fireEvent.click(await screen.findByRole("button", { name: "Show QR code" }));
    await waitFor(() => expect(strip()).toBeTruthy());
    expect(calls.find((c) => c.path.endsWith("/order-qr"))?.body).toEqual({ number: "034" });
    expect(screen.getByText("034 On the customer’s screen")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect((await axe(view.container)).violations).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    await waitFor(() => expect(strip()).toBeNull());
  });

  it("the filled button is the next step: the code for a new number, READY for a waiting one", async () => {
    await start({ screen: true, mode: "staff", number: null });
    const filled = (name: string) =>
      screen.getByRole("button", { name }).className.includes("bg-pearl");
    type("34");
    await screen.findByRole("button", { name: "Show QR code" });
    expect(filled("Show QR code")).toBe(true);
    expect(filled("Food is ready")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    type("43");
    expect(filled("Show QR code")).toBe(false);
    expect(filled("Food is ready")).toBe(true);
  });

  it("ORDORAGO gives the number: no code button, and Next number names the one on screen", async () => {
    const { calls } = await start(
      { screen: true, mode: "auto", number: "035" },
      { [`${PATH}/next`]: () => Response.json({ screen: true, mode: "auto", number: "036" }) },
    );
    await waitFor(() => expect(strip()).toBeTruthy());
    expect(screen.queryByRole("button", { name: /New order/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Show QR code" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Next number" }));
    expect(await screen.findByText("036")).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith("/next"))?.body).toEqual({ number: "035" });
  });

  it("when the screen is gone, its button and strip go too", async () => {
    await start(
      { screen: true, mode: "staff", number: "034" },
      {
        [`${PATH}/hide`]: () =>
          Response.json({ code: "order_qr_unavailable", message: "" }, { status: 409 }),
      },
    );
    fireEvent.click(await screen.findByRole("button", { name: "Hide" }));
    // Where the line was, the refusal is said until OK
    fireEvent.click(await screen.findByRole("button", { name: "OK" }));
    await waitFor(() => expect(strip()).toBeNull());
    type("34");
    expect(screen.queryByRole("button", { name: "Show QR code" })).toBeNull();
  });

  it("offline, a code is never saved for later", async () => {
    await start({ screen: true, mode: "staff", number: null }, { [PATH]: offlineFetch });
    type("34");
    const show = await screen.findByRole("button", { name: "Show QR code" });
    fireEvent.click(show);
    await screen.findByRole("alert");
    await waitFor(() => expect(show).toHaveProperty("disabled", true));
    expect(window.localStorage.getItem("ordorago:staff-taps") ?? "[]").toBe("[]");
    // What was typed is still there to try again
    expect(screen.getByRole("status", { name: "Type the order number" }).textContent).toBe("34");
  });
});
