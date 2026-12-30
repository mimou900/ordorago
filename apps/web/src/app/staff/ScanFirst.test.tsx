// The staff screen where customers scan first (docs/design/scan-first.html, decision 91).
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "../../../test/render";
import type { Arrivals, StaffOrder } from "@/staff/queue";
import { StaffQueue } from "./StaffQueue";

const BRANCH = "b0000000-0000-4000-8000-000000000001";
const now = () => new Date().toISOString();
const order = (number: string, over: Partial<StaffOrder> = {}): StaffOrder => ({
  id: `id-${number}`,
  number,
  status: "WAITING",
  createdAt: now(),
  readyPendingUntil: null,
  readyAt: null,
  acknowledgedAt: null,
  collectedAt: null,
  onTheWay: false,
  recalled: false,
  closedAt: null,
  scan: "confirmed",
  ...over,
});
const phone = (number: string) => ({ id: `phone-${number}`, number, createdAt: now() });

type Reply = { status?: number; body: unknown };
/** The tablet at a counter where people scan first; `answers` by "METHOD path-end". */
async function open(arrivals: Arrivals, orders: StaffOrder[], answers: Record<string, Reply> = {}) {
  const calls: { path: string; body: unknown }[] = [];
  let send: (event: string, data: unknown) => void = () => undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = new URL(url).pathname;
      if (path === "/v1/device") {
        return Response.json({
          device: { id: "d1", name: "Till", mode: "queue" },
          branch: {
            id: BRANCH,
            name: "Kebab House",
            pickupText: "",
            settings: {
              numberFormat: { kind: "range", min: 1, max: 999 },
              languages: ["en"],
              counter: "first",
            },
          },
        });
      }
      if (path.endsWith("/stream")) {
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              send = (event, data) =>
                controller.enqueue(
                  new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
                );
              send("arrivals", arrivals);
              send("queue", { orders });
            },
          }),
        );
      }
      calls.push({ path, body: init.body ? JSON.parse(String(init.body)) : undefined });
      const found = Object.entries(answers).find(([end]) => path.endsWith(end))?.[1];
      return Response.json(found?.body ?? { code: "not_found", message: "" }, {
        status: found ? (found.status ?? 200) : 404,
      });
    }),
  );
  const { container } = renderWithIntl(<StaffQueue locales={["en"]} />);
  await screen.findByText("Live");
  return { calls, container, send: (event: string, data: unknown) => send(event, data) };
}
const region = (name: RegExp) => within(screen.getByRole("region", { name }));
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("ordorago:device-key", "k".repeat(43));
  window.matchMedia ??= (() => ({ matches: false })) as unknown as typeof window.matchMedia;
});
beforeEach(() => window.localStorage.setItem("ordorago:staff-practice", "1"));
afterEach(() => vi.unstubAllGlobals());

describe("staff screen, customers scan first", () => {
  it("the first time, the practice shows this way: their number first, and nothing is sent", async () => {
    window.localStorage.removeItem("ordorago:staff-practice");
    const { calls } = await open({ receipts: false, waiting: [phone("043")] }, [order("012")]);
    fireEvent.click(await screen.findByRole("button", { name: "Start practice" }));
    // Seen, and read aloud
    expect(screen.getAllByText(/A customer scanned. Their phone shows 043/)).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /New order/ })).toBeNull();
    press("Number 043 at the counter. Accept");
    press(/^Order 041/);
    expect(screen.queryByRole("button", { name: /at the counter. Accept/ })).toBeNull();
    expect(calls).toEqual([]);
  });

  it("shows the phones to accept in their own list and says what to ask", async () => {
    const { container } = await open({ receipts: false, waiting: [phone("043"), phone("044")] }, [
      order("041"),
    ]);
    expect(
      region(/^New 2/).getByRole("button", { name: /^Number 043 at the counter/ }),
    ).toBeTruthy();
    expect(region(/^Preparing 1/).getByRole("button", { name: /^Order 041/ })).toBeTruthy();
    expect(screen.getByText("Ask: “What number is on your phone?”")).toBeTruthy();
    // Any number is on a tile here
    expect(screen.queryByRole("button", { name: "Other number" })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect((await axe(container)).violations).toEqual([]);
  });

  it("one tap accepts; undo gives the phone back", async () => {
    const { calls, send } = await open({ receipts: false, waiting: [phone("043")] }, [], {
      "/accept": { status: 201, body: order("043") },
      "/unaccept": { body: order("043", { status: "CANCELLED", closedAt: now() }) },
    });
    press(/^Number 043/);
    await screen.findByRole("button", { name: /^Order 043/ });
    expect(screen.getByRole("region", { name: /^Preparing 1/ })).toBeTruthy();
    expect(calls[0]).toEqual({
      path: `/v1/branches/${BRANCH}/arrivals/phone-043/accept`,
      body: {},
    });
    expect(screen.getByRole("region", { name: /^New 0/ })).toBeTruthy();
    press("Undo");
    await waitFor(() => expect(screen.getByRole("region", { name: /^Preparing 0/ })).toBeTruthy());
    expect(calls[1]?.path).toBe("/v1/orders/id-043/unaccept");
    send("arrivals", { receipts: false, waiting: [phone("043")] });
    expect(await region(/^New/).findByRole("button", { name: /^Number 043/ })).toBeTruthy();
  });

  it("the till's own number is typed, and one that is open can't be accepted twice", async () => {
    const { calls } = await open({ receipts: true, waiting: [phone("K1")] }, [order("007")], {
      "/accept": { status: 201, body: order("088") },
    });
    press(/^Number K1/);
    const pad = within(screen.getByRole("dialog", { name: "Number on K1’s receipt" }));
    fireEvent.click(pad.getByRole("button", { name: "7" }));
    expect(pad.getByText("007 is already open. Check the receipt.")).toBeTruthy();
    fireEvent.click(pad.getByRole("button", { name: "Delete last digit" }));
    for (const d of "88") fireEvent.click(pad.getByRole("button", { name: d }));
    fireEvent.click(pad.getByRole("button", { name: "Accept 088" }));
    await region(/^Preparing/).findByRole("button", { name: /^Order 088/ });
    expect(calls[0]?.body).toEqual({ number: "088" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a customer without a phone gets the next number, for staff to say", async () => {
    const { calls } = await open({ receipts: false, waiting: [] }, [], {
      "/arrivals": { status: 201, body: order("045", { scan: "skipped" }) },
    });
    expect(screen.getByText("Ask the customer to scan the code")).toBeTruthy();
    press("+ Customer without a phone");
    expect(await screen.findByText("Tell the customer this number")).toBeTruthy();
    expect(calls[0]?.path).toBe(`/v1/branches/${BRANCH}/arrivals`);
  });

  it("where the till prints numbers, that customer's receipt number is typed", async () => {
    const { calls } = await open({ receipts: true, waiting: [] }, []);
    press("+ Customer without a phone");
    expect(screen.getByRole("dialog", { name: "Other number" })).toBeTruthy();
    expect(calls).toEqual([]);
  });

  it("says when a phone stays silent, so the number is called out", async () => {
    await open(
      { receipts: false, waiting: [] },
      [
        order("041", { silent: true }),
        order("040", { silent: true, status: "READY", readyAt: now() }),
      ],
      {
        "/ready": {
          status: 202,
          body: order("041", { silent: true, readyPendingUntil: now() }),
        },
      },
    );
    expect(
      region(/^Ready 1/).getByRole("button", { name: /^040 is ready. Their phone is silent/ }),
    ).toBeTruthy();
    press(/^Order 041/);
    expect(await screen.findByText("Their phone is silent. Call the number out loud")).toBeTruthy();
  });

  it("the customer left: it says so, and nothing is accepted", async () => {
    await open({ receipts: false, waiting: [phone("043")] }, [], {
      "/accept": { status: 409, body: { code: "arrival_gone", message: "" } },
    });
    press(/^Number 043/);
    expect((await screen.findByRole("alert")).textContent).toContain("043 left");
  });

  it("the owner goes back to the other way: the list disappears", async () => {
    const { send } = await open({ receipts: false, waiting: [phone("043")] }, []);
    send("arrivals", null);
    await waitFor(() => expect(screen.queryByRole("region", { name: /^New/ })).toBeNull());
    expect(screen.getByRole("button", { name: "Other number" })).toBeTruthy();
  });
});
