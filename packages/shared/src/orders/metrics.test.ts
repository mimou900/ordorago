import { describe, expect, it } from "vitest";
import { readyToCollectedMs, recallCount } from "./metrics.ts";
import type { OrderEvent, OrderEventType } from "./state-machine.ts";

const T0 = new Date("2026-11-02T12:00:00.000Z").getTime();
const event = (type: OrderEventType, seconds: number): OrderEvent => ({
  type,
  actor: { kind: "system" },
  at: new Date(T0 + seconds * 1000),
  payload: {},
});

describe("readyToCollectedMs", () => {
  it("measures from READY to COLLECTED", () => {
    expect(readyToCollectedMs([event("ready", 10), event("collected", 70)])).toBe(60_000);
  });

  it("counts from the last READY after a recall, not the first", () => {
    const events = [
      event("ready", 10),
      event("ready_recalled", 20),
      event("ready", 100),
      event("collected", 130),
    ];
    expect(readyToCollectedMs(events)).toBe(30_000);
  });

  it("uses the final collection when COLLECTED was undone", () => {
    const events = [
      event("ready", 10),
      event("collected", 20),
      event("collected_undone", 30),
      event("collected", 50),
    ];
    expect(readyToCollectedMs(events)).toBe(40_000);
  });

  it("is null for an order that was never collected", () => {
    expect(readyToCollectedMs([event("ready", 10), event("expired", 99)])).toBeNull();
  });

  it("is null for a collection with no READY before it", () => {
    expect(readyToCollectedMs([event("created", 0), event("collected", 5)])).toBeNull();
  });
});

describe("recallCount", () => {
  it("counts recalls, so owners can see how often READY is pressed too early", () => {
    expect(recallCount([event("ready", 1), event("ready_recalled", 2)])).toBe(1);
    expect(recallCount([event("ready", 1), event("collected", 2)])).toBe(0);
  });
});
