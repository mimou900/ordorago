import { describe, expect, it } from "vitest";
import { QUEUE_KINDS, liveChannel, parseLiveMessage } from "./live.ts";

const orderId = "0b6d4c52-3f5e-4b8e-9a43-2f0c8d1e7a10";

describe("live messages", () => {
  it("reads a valid message", () => {
    expect(
      parseLiveMessage(JSON.stringify({ orderId, audience: "all", kind: "order.ready" })),
    ).toEqual({ orderId, audience: "all", kind: "order.ready" });
  });

  it.each([
    ["not JSON", "{oops"],
    ["no order id", JSON.stringify({ audience: "all", kind: "order.ready" })],
    ["an unknown audience", JSON.stringify({ orderId, audience: "customer", kind: "x" })],
    [
      "extra fields (never order data)",
      JSON.stringify({ orderId, audience: "all", kind: "x", number: "7" }),
    ],
    ["an empty kind", JSON.stringify({ orderId, audience: "staff", kind: "" })],
  ])("ignores %s", (_what, raw) => {
    expect(parseLiveMessage(raw)).toBeNull();
  });

  it("reads an order QR screen message, which names nothing", () => {
    expect(parseLiveMessage(JSON.stringify({ audience: "order_qr" }))).toEqual({
      audience: "order_qr",
    });
    expect(parseLiveMessage(JSON.stringify({ audience: "order_qr", number: "7" }))).toBeNull();
  });

  it("names one channel per branch under the prefix", () => {
    expect(liveChannel("ordorago", "b1")).toBe("ordorago:live:b1");
  });

  it("counts only the changes that move an order in or out of WAITING as queue changes", () => {
    expect([...QUEUE_KINDS].sort()).toEqual([
      "order.cancelled",
      "order.expired",
      "order.ready",
      "order.recalled",
    ]);
    expect(QUEUE_KINDS.has("order.acknowledged")).toBe(false);
  });
});
