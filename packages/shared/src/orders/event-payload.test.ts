import { describe, expect, it } from "vitest";
import { parseOrderEventPayload } from "./event-payload.ts";
import {
  acknowledge,
  cancel,
  collect,
  commitReady,
  createOrder,
  expire,
  recall,
  requestReady,
  undoCollect,
  undoReady,
  type Actor,
  type OrderEvent,
  type TransitionResult,
} from "./state-machine.ts";

const T0 = new Date("2026-11-02T12:00:00.000Z");
const at = (ms: number) => new Date(T0.getTime() + ms);
const staff: Actor = { kind: "staff", userId: "staff-1" };
const system: Actor = { kind: "system" };
const customer: Actor = { kind: "customer" };

function value(result: TransitionResult) {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

/** One example of every event the state machine can emit. */
function everyEvent(): OrderEvent[] {
  const created = createOrder({ number: "034", source: "customer", now: T0, actor: customer });
  const pending = value(requestReady(created.state, T0, staff));
  const undone = value(undoReady(pending.state, at(1000), staff));
  const ready = value(commitReady(pending.state, at(3000), system));
  const recalled = value(recall(ready.state, at(3500), staff));
  const acked = value(acknowledge(ready.state, at(4000), customer));
  const collected = value(collect(acked.state, at(5000), staff));
  const reopened = value(undoCollect(collected.state, at(6000), staff));
  const cancelled = value(
    cancel(created.state, at(1000), staff, { confirmed: true, reason: "out_of_stock" }),
  );
  const expired = value(expire(created.state, at(9000), system));
  return [
    created,
    pending,
    undone,
    ready,
    recalled,
    acked,
    collected,
    reopened,
    cancelled,
    expired,
  ].map((t) => t.event);
}

describe("order event payloads", () => {
  it("cover every event type the state machine emits", () => {
    expect(everyEvent().map((e) => e.type)).toEqual([
      "created",
      "ready_requested",
      "ready_undone",
      "ready",
      "ready_recalled",
      "acknowledged",
      "collected",
      "collected_undone",
      "cancelled",
      "expired",
    ]);
  });

  it.each(everyEvent().map((e) => [e.type, e] as const))(
    "the %s payload passes the allowlist",
    (_type, event) => {
      expect(parseOrderEventPayload(event.type, event.payload)).toEqual({ ok: true });
    },
  );

  // Personal data must never reach the audit log (Blueprint §10)
  it.each([
    ["created", { source: "customer", email: "anna@example.com" }],
    ["created", { source: "customer", phone: "+37060000000" }],
    ["ready_requested", { pendingUntil: at(3000), name: "Anna" }],
    ["cancelled", { reason: "other", endpoint: "https://push.example/abc" }],
    ["acknowledged", { userAgent: "Mozilla/5.0" }],
    ["ready_recalled", { cycle: 1, note: "customer was rude" }],
  ] as const)("rejects an extra field on %s: %j", (type, payload) => {
    expect(parseOrderEventPayload(type, payload)).toEqual({
      ok: false,
      error: expect.stringContaining("Unrecognized key"),
    });
  });

  it("rejects a cancel reason outside the fixed list, which could carry free text", () => {
    expect(parseOrderEventPayload("cancelled", { reason: "Anna called, +37060000000" }).ok).toBe(
      false,
    );
  });

  it("accepts only a positive whole cycle number on READY and recall", () => {
    for (const type of ["ready", "ready_recalled"] as const) {
      expect(parseOrderEventPayload(type, {}).ok).toBe(false);
      expect(parseOrderEventPayload(type, { cycle: 0 }).ok).toBe(false);
      expect(parseOrderEventPayload(type, { cycle: "1" }).ok).toBe(false);
    }
  });

  it("rejects an unknown event type", () => {
    expect(parseOrderEventPayload("customer_profile" as never, {})).toEqual({
      ok: false,
      error: "unknown event type customer_profile",
    });
  });
});
