import { act, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "../../../../test/render";
import { OFFLINE_AFTER_MS, OrderQrScreen, SCANNED_MS, type OrderQrTexts } from "./OrderQrScreen";

const words = (l: string): OrderQrTexts => ({
  yourOrder: `${l} your order`,
  scan: `${l} scan it`,
  noApp: `${l} no app`,
  scanned: `${l} order {number} is on your phone`,
  scannedNext: `${l} go sit down`,
  idle: `${l} order here`,
  idleNext: `${l} your code shows here`,
  offline: `${l} listen for your number`,
  offlineWhy: `${l} offline`,
});
const texts = { lt: words("LT"), en: words("EN") };
const info = {
  device: { id: "d3", name: "Till", mode: "order_qr" },
  counterCode: "demqr234",
  branch: {
    id: "b1",
    name: "Kepykla",
    pickupText: "",
    defaultLocale: "lt",
    logoUrl: null,
    settings: { numberFormat: { kind: "range", min: 1, max: 999 }, languages: ["lt", "en"] },
  },
};

let push: ((state: unknown) => void) | null;
let end: (() => void) | null;
let connections: number;
let replaced: string[];
let device: () => Response;

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.setItem("ordorago:device-key", "q".repeat(43));
  push = end = null;
  connections = 0;
  replaced = [];
  device = () => Response.json(info);
  vi.stubGlobal("location", {
    origin: "https://app.test",
    replace: (url: string) => replaced.push(url),
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith("/v1/device")) return device();
      connections += 1;
      const encoder = new TextEncoder();
      return new Response(
        new ReadableStream({
          start(controller) {
            push = (state) =>
              controller.enqueue(
                encoder.encode(`event: state\ndata: ${JSON.stringify(state)}\n\n`),
              );
            end = () => controller.close();
          },
        }),
        { status: 200, headers: { "content-type": "text/event-stream" } },
      );
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const settle = (ms = 0) =>
  act(async () => {
    for (let i = 0; i < 8; i += 1) await vi.advanceTimersByTimeAsync(0);
    if (ms) await vi.advanceTimersByTimeAsync(ms);
  });
const send = async (state: unknown) => {
  push?.(state);
  await settle();
};
const offer = (number: string, ticket = "abcdefgh2345") => ({ number, ticket });
const empty = { mode: "staff", offer: null, scanned: null };

async function show(first: unknown) {
  renderWithIntl(<OrderQrScreen texts={texts} linkOrigin="https://ordorago.test" />);
  await settle();
  await send(first);
}

describe("OrderQrScreen", () => {
  it("between orders it says where the code will show, in both languages", async () => {
    await show(empty);
    expect(screen.getByRole("heading", { name: "LT order here" })).toBeTruthy();
    expect(screen.getByText("EN your code shows here").getAttribute("lang")).toBe("en");
    expect(screen.queryByRole("img", { name: /QR code/ })).toBeNull();
  });

  it("shows the number and its QR code, which changes with the ticket", async () => {
    await show({ ...empty, offer: offer("034") });
    expect(screen.getByRole("heading", { name: "034" })).toBeTruthy();
    const first = screen.getByRole("img", { name: "QR code for order 034" }).getAttribute("src");
    expect(first).toMatch(/^data:image\/svg\+xml,/);
    await send({ ...empty, offer: offer("035", "zzzzzzzz2345") });
    const next = screen.getByRole("img", { name: "QR code for order 035" }).getAttribute("src");
    expect(next).not.toBe(first);
  });

  it("after a scan the code goes at once, and the screen is free again after 4 seconds", async () => {
    await show({ ...empty, offer: offer("034") });
    await send({ ...empty, scanned: { id: 5, number: "034" } });
    expect(screen.getByRole("heading", { name: "LT order 034 is on your phone" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: /QR code/ })).toBeNull();
    await settle(SCANNED_MS);
    expect(screen.getByRole("heading", { name: "LT order here" })).toBeTruthy();
    // The same scan, told again after a reconnect, is old news
    await send({ ...empty, scanned: { id: 5, number: "034" } });
    expect(screen.queryByText(/is on your phone/)).toBeNull();
  });

  it("a code staff just asked for doesn't wait behind the last scan", async () => {
    await show({ ...empty, offer: offer("034") });
    await send({ ...empty, scanned: { id: 5, number: "034" } });
    await send({ ...empty, offer: offer("035"), scanned: { id: 5, number: "034" } });
    expect(screen.getByRole("heading", { name: "035" })).toBeTruthy();
  });

  it("automatic numbers: the scan shows first, then the next code by itself", async () => {
    await show({ mode: "auto", offer: offer("034"), scanned: null });
    await send({ mode: "auto", offer: offer("035"), scanned: { id: 5, number: "034" } });
    expect(screen.getByText("LT order 034 is on your phone")).toBeTruthy();
    await settle(SCANNED_MS);
    expect(screen.getByRole("heading", { name: "035" })).toBeTruthy();
  });

  it("a short gap changes nothing; offline, the old code goes", async () => {
    await show({ ...empty, offer: offer("034") });
    end?.();
    await settle(1_100);
    expect(connections).toBe(2);
    expect(screen.getByRole("heading", { name: "034" })).toBeTruthy();
    await settle(OFFLINE_AFTER_MS);
    expect(screen.getByRole("heading", { name: "LT listen for your number" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: /QR code/ })).toBeNull();
    await send({ ...empty, offer: offer("036") });
    expect(screen.getByRole("heading", { name: "036" })).toBeTruthy();
  });

  it("sends other devices to their own page, and a revoked one to set-up", async () => {
    device = () => Response.json({ ...info, device: { ...info.device, mode: "counter" } });
    const { unmount } = renderWithIntl(<OrderQrScreen texts={texts} linkOrigin="" />);
    await settle();
    expect(replaced).toEqual(["/staff/counter"]);
    unmount();
    device = () => Response.json({ code: "unauthorized" }, { status: 401 });
    renderWithIntl(<OrderQrScreen texts={texts} linkOrigin="" />);
    await settle();
    expect(replaced.at(-1)).toBe("/staff");
    expect(window.localStorage.getItem("ordorago:device-key")).toBeNull();
  });
});
