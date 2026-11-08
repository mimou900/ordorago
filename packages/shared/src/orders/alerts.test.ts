import { describe, expect, it } from "vitest";
import { isAlertCurrent } from "./alerts.ts";
import {
  acknowledge,
  cancel,
  collect,
  commitReady,
  createOrder,
  recall,
  requestReady,
  type Actor,
  type OrderState,
  type TransitionResult,
} from "./state-machine.ts";

const T0 = new Date("2026-11-04T12:00:00.000Z");
const at = (s: number) => new Date(T0.getTime() + s * 1000);
const staff: Actor = { kind: "staff", userId: "staff-1" };
const system: Actor = { kind: "system" };
const customer: Actor = { kind: "customer" };

function ok(result: TransitionResult) {
  if (!result.ok) throw new Error(result.error.code);
  return result.value.state;
}

const waiting = () =>
  createOrder({ number: "034", source: "customer", now: T0, actor: customer }).state;
const readyAt = (order: OrderState, s: number) =>
  ok(commitReady(ok(requestReady(order, at(s - 3), staff)), at(s), system));
const ready = () => readyAt(waiting(), 3);
const recalled = () => ok(recall(ready(), at(20), staff));
const readyAgain = () => readyAt(recalled(), 33);

describe("isAlertCurrent: the worker drops alerts the order has moved past", () => {
  it("sends the READY alert of the current cycle", () => {
    expect(isAlertCurrent(ready(), { kind: "ready", cycle: 1 })).toBe(true);
  });

  it("drops a READY alert after a quick recall, before it went out", () => {
    expect(isAlertCurrent(recalled(), { kind: "ready", cycle: 1 })).toBe(false);
  });

  it("drops the cycle-1 READY alert once cycle 2 is READY, and sends cycle 2", () => {
    expect(isAlertCurrent(readyAgain(), { kind: "ready", cycle: 1 })).toBe(false);
    expect(isAlertCurrent(readyAgain(), { kind: "ready", cycle: 2 })).toBe(true);
  });

  it("sends a reminder only while READY, not acknowledged, in the same cycle", () => {
    expect(isAlertCurrent(ready(), { kind: "reminder", cycle: 1 })).toBe(true);
    const acked = ok(acknowledge(ready(), at(5), customer));
    expect(isAlertCurrent(acked, { kind: "reminder", cycle: 1 })).toBe(false);
    expect(isAlertCurrent(recalled(), { kind: "reminder", cycle: 1 })).toBe(false);
    expect(isAlertCurrent(readyAgain(), { kind: "reminder", cycle: 1 })).toBe(false);
  });

  it("sends a correction only while the order is still recalled in that cycle", () => {
    expect(isAlertCurrent(recalled(), { kind: "correction", cycle: 1 })).toBe(true);
    expect(isAlertCurrent(readyAgain(), { kind: "correction", cycle: 1 })).toBe(false);
    expect(isAlertCurrent(ready(), { kind: "correction", cycle: 1 })).toBe(false);
  });

  it("sends a cancellation only for a cancelled order", () => {
    const cancelled = ok(cancel(ready(), at(30), staff, { confirmed: true }));
    expect(isAlertCurrent(cancelled, { kind: "cancelled", cycle: 1 })).toBe(true);
    expect(isAlertCurrent(ready(), { kind: "cancelled", cycle: 1 })).toBe(false);
  });

  it("sends nothing about READY once the order is collected", () => {
    const done = ok(collect(ready(), at(40), staff));
    expect(isAlertCurrent(done, { kind: "ready", cycle: 1 })).toBe(false);
    expect(isAlertCurrent(done, { kind: "reminder", cycle: 1 })).toBe(false);
  });
});
