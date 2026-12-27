import { describe, expect, it } from "vitest";
import {
  CANCEL_REASONS,
  COLLECTED_UNDO_WINDOW_MS,
  READY_UNDO_WINDOW_MS,
  acknowledge,
  cancel,
  collect,
  commitReady,
  createOrder,
  customerView,
  expire,
  isOnTheWay,
  notCollected,
  recall,
  requestReady,
  staffView,
  undoCollect,
  undoReady,
  type Actor,
  type OrderState,
  type TransitionResult,
} from "./state-machine.ts";

// ---------------------------------------------------------------- helpers

const T0 = new Date("2026-11-02T12:00:00.000Z");
const at = (ms: number) => new Date(T0.getTime() + ms);
const seconds = (s: number) => s * 1000;

const staff: Actor = { kind: "staff", userId: "staff-1" };
const otherStaff: Actor = { kind: "staff", userId: "staff-2" };
const customer: Actor = { kind: "customer" };
const system: Actor = { kind: "system" };

/** Unwraps a successful transition, failing the test with the error code otherwise. */
function ok(result: TransitionResult) {
  if (!result.ok) throw new Error(`expected success, got ${result.error.code}`);
  return result.value;
}

/** Asserts a transition was rejected with `code` and returns nothing usable. */
function rejected(result: TransitionResult, code: string) {
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error.code).toBe(code);
}

const waiting = (): OrderState =>
  createOrder({ number: "034", source: "customer", now: T0, actor: customer }).state;

/** A WAITING order with READY tapped at T0 (window ends at T0 + 3 s). */
const pending = (): OrderState => ok(requestReady(waiting(), T0, staff)).state;

/** A committed READY order, committed exactly when the window ended. */
const ready = (): OrderState => ok(commitReady(pending(), at(READY_UNDO_WINDOW_MS), system)).state;

/** A COLLECTED order, collected at T0 + 60 s. */
const collected = (): OrderState => ok(collect(ready(), at(seconds(60)), staff)).state;

const cancelled = (): OrderState => ok(cancel(waiting(), T0, staff, { confirmed: true })).state;

const expired = (): OrderState => ok(expire(waiting(), T0, system)).state;

// ---------------------------------------------------------------- constants

describe("undo windows", () => {
  it("holds READY for exactly 3 seconds", () => {
    expect(READY_UNDO_WINDOW_MS).toBe(3000);
  });

  it("lets COLLECTED be undone for exactly 2 minutes", () => {
    expect(COLLECTED_UNDO_WINDOW_MS).toBe(120_000);
  });
});

// ---------------------------------------------------------------- creation

describe("createOrder", () => {
  it("starts WAITING with every timestamp empty and no pending READY", () => {
    const result = createOrder({ number: "034", source: "customer", now: T0, actor: customer });
    expect(result.state).toEqual({
      number: "034",
      source: "customer",
      status: "WAITING",
      createdAt: T0,
      readyPendingUntil: null,
      readyAt: null,
      acknowledgedAt: null,
      collectedAt: null,
      cancelledAt: null,
      closedAt: null,
      readyCycle: 0,
      recalledAt: null,
    });
    expect(result.event).toEqual({
      type: "created",
      actor: customer,
      at: T0,
      payload: { source: "customer" },
    });
  });

  it("does not notify anyone: nothing customer-facing has happened yet", () => {
    expect(
      createOrder({ number: "034", source: "staff", now: T0, actor: staff }).outbox,
    ).toBeNull();
  });

  it("supports staff pressing READY on a number nobody connected to: create, then the same 3 s window", () => {
    const created = createOrder({ number: "071", source: "staff", now: T0, actor: staff }).state;
    const tapped = ok(requestReady(created, T0, staff));
    expect(tapped.state.status).toBe("WAITING");
    expect(tapped.state.readyPendingUntil).toEqual(at(3000));
    const committed = ok(commitReady(tapped.state, at(3000), system));
    expect(committed.state.status).toBe("READY");
  });
});

// ---------------------------------------------------------------- READY window (server-held)

describe("requestReady: the staff tap opens the 3 s window", () => {
  it("sets ready_pending_until = now + 3 s and keeps the order WAITING", () => {
    const { state } = ok(requestReady(waiting(), T0, staff));
    expect(state.status).toBe("WAITING");
    expect(state.readyPendingUntil).toEqual(at(3000));
    expect(state.readyAt).toBeNull();
  });

  it("records an audit event but writes NO outbox row: no customer is alerted during the window", () => {
    const result = ok(requestReady(waiting(), T0, staff));
    expect(result.event).toEqual({
      type: "ready_requested",
      actor: staff,
      at: T0,
      payload: { pendingUntil: at(3000) },
    });
    expect(result.outbox).toBeNull();
  });

  it("starts the window when the server receives the tap (offline taps arrive late)", () => {
    const receivedLate = at(seconds(45));
    const { state } = ok(requestReady(waiting(), receivedLate, staff));
    expect(state.readyPendingUntil).toEqual(at(seconds(48)));
  });

  it("two tablets tapping the same order: the second tap neither extends nor restarts the window", () => {
    const first = ok(requestReady(waiting(), T0, staff)).state;
    const second = requestReady(first, at(1500), otherStaff);
    rejected(second, "ready_already_pending");
    if (!second.ok) expect(second.error.pendingUntil).toEqual(at(3000));
  });

  it("rejects a tap on an order that is already READY", () => {
    rejected(requestReady(ready(), at(seconds(10)), staff), "already_ready");
  });

  it.each([
    ["COLLECTED", collected],
    ["CANCELLED", cancelled],
    ["EXPIRED", expired],
  ])("rejects a tap on a %s order", (_status, make) => {
    rejected(requestReady(make(), at(seconds(200)), staff), "order_closed");
  });
});

describe("undoReady: undo inside the window", () => {
  it("clears the pending field right after the tap", () => {
    const { state } = ok(undoReady(pending(), at(1), staff));
    expect(state.status).toBe("WAITING");
    expect(state.readyPendingUntil).toBeNull();
  });

  it("still works at 2.999 s", () => {
    const { state } = ok(undoReady(pending(), at(2999), staff));
    expect(state.readyPendingUntil).toBeNull();
  });

  it("records an audit event and no outbox row: customers never knew", () => {
    const result = ok(undoReady(pending(), at(1000), staff));
    expect(result.event).toEqual({ type: "ready_undone", actor: staff, at: at(1000), payload: {} });
    expect(result.outbox).toBeNull();
  });

  it("lets another tablet undo a tap it did not make", () => {
    expect(ok(undoReady(pending(), at(1000), otherStaff)).state.readyPendingUntil).toBeNull();
  });

  it("allows a fresh READY tap after an undo, with a new full window", () => {
    const undone = ok(undoReady(pending(), at(1000), staff)).state;
    const retapped = ok(requestReady(undone, at(5000), staff)).state;
    expect(retapped.readyPendingUntil).toEqual(at(8000));
  });
});

describe("undoReady: undo arriving late", () => {
  it("is rejected at exactly 3 s: the window is closed even if the commit job has not run yet", () => {
    rejected(undoReady(pending(), at(3000), staff), "already_sent");
  });

  it("is rejected after the commit: the staff screen shows 'Already sent'", () => {
    rejected(undoReady(ready(), at(3500), staff), "already_sent");
  });

  it("is rejected when nothing is pending", () => {
    rejected(undoReady(waiting(), at(1000), staff), "nothing_to_undo");
  });

  it.each([
    ["COLLECTED", collected],
    ["CANCELLED", cancelled],
    ["EXPIRED", expired],
  ])("is rejected on a %s order", (_status, make) => {
    rejected(undoReady(make(), at(seconds(200)), staff), "order_closed");
  });
});

describe("commitReady: the delayed job commits after 3 s", () => {
  it("turns the order READY at the end of the window", () => {
    const { state } = ok(commitReady(pending(), at(3000), system));
    expect(state.status).toBe("READY");
    expect(state.readyAt).toEqual(at(3000));
    expect(state.readyPendingUntil).toBeNull();
  });

  it("writes the event AND the outbox row together, so the worker alerts customers", () => {
    const result = ok(commitReady(pending(), at(3000), system));
    expect(result.event).toEqual({
      type: "ready",
      actor: system,
      at: at(3000),
      payload: { cycle: 1 },
    });
    expect(result.outbox).toEqual({ kind: "order.ready" });
  });

  it("starts alert cycle 1: the cycle is part of every alert's idempotency key", () => {
    expect(ok(commitReady(pending(), at(3000), system)).state.readyCycle).toBe(1);
  });

  it("refuses to commit early, at 2.999 s", () => {
    rejected(commitReady(pending(), at(2999), system), "window_open");
  });

  it("does nothing if the tap was undone: the job finds no pending field", () => {
    const undone = ok(undoReady(pending(), at(1000), staff)).state;
    rejected(commitReady(undone, at(3000), system), "not_pending");
  });

  it("worker restart during the window: a job that runs late still commits once, at its real time", () => {
    const { state } = ok(commitReady(pending(), at(seconds(40)), system));
    expect(state.status).toBe("READY");
    expect(state.readyAt).toEqual(at(seconds(40)));
  });

  it("worker restart after the commit: a replayed job is a no-op, so customers are alerted once", () => {
    const committed = ok(commitReady(pending(), at(3000), system)).state;
    rejected(commitReady(committed, at(3200), system), "not_pending");
  });

  it("two tablets tapping the same order produce exactly one commit", () => {
    const first = ok(requestReady(waiting(), T0, staff)).state;
    const second = requestReady(first, at(500), otherStaff);
    expect(second.ok).toBe(false);
    const committed = ok(commitReady(first, at(3000), system)).state;
    rejected(commitReady(committed, at(3000), system), "not_pending");
  });

  it.each([
    ["CANCELLED", cancelled],
    ["EXPIRED", expired],
  ])("does not resurrect a %s order", (_status, make) => {
    rejected(commitReady(make(), at(seconds(10)), system), "not_pending");
  });
});

// ---------------------------------------------------------------- what customers and staff see

describe("views", () => {
  it("customers and the counter screen never see the pending READY", () => {
    expect(customerView(pending())).toEqual({
      status: "WAITING",
      acknowledged: false,
      recalled: false,
    });
    expect(customerView(pending())).not.toHaveProperty("readyPendingUntil");
  });

  it("customers see READY only after the commit", () => {
    expect(customerView(ready())).toEqual({
      status: "READY",
      acknowledged: false,
      recalled: false,
    });
  });

  it("staff screens get the server's pending timestamp to draw the countdown", () => {
    expect(staffView(pending())).toEqual({
      status: "WAITING",
      readyPendingUntil: at(3000),
      onTheWay: false,
      recalled: false,
    });
  });

  it("'on the way' is READY with acknowledged_at set", () => {
    const acked = ok(acknowledge(ready(), at(seconds(5)), customer)).state;
    expect(isOnTheWay(acked)).toBe(true);
    expect(isOnTheWay(ready())).toBe(false);
    expect(staffView(acked).onTheWay).toBe(true);
    expect(customerView(acked).acknowledged).toBe(true);
  });

  it("an acknowledged order that was collected is no longer on the way", () => {
    const acked = ok(acknowledge(ready(), at(seconds(5)), customer)).state;
    const done = ok(collect(acked, at(seconds(30)), staff)).state;
    expect(isOnTheWay(done)).toBe(false);
  });
});

// ---------------------------------------------------------------- acknowledge ("I'm coming")

describe("acknowledge", () => {
  it("sets acknowledged_at on a READY order and never changes the status", () => {
    const result = ok(acknowledge(ready(), at(seconds(5)), customer));
    expect(result.state.status).toBe("READY");
    expect(result.state.acknowledgedAt).toEqual(at(seconds(5)));
    expect(result.event.type).toBe("acknowledged");
    expect(result.outbox).toEqual({ kind: "order.acknowledged" });
  });

  it("a second phone on the same shared order keeps the first time", () => {
    const first = ok(acknowledge(ready(), at(seconds(5)), customer)).state;
    rejected(acknowledge(first, at(seconds(8)), customer), "already_acknowledged");
  });

  it("is rejected while WAITING, even with READY pending: customers cannot see it yet", () => {
    rejected(acknowledge(waiting(), at(1000), customer), "not_ready");
    rejected(acknowledge(pending(), at(1000), customer), "not_ready");
  });

  it.each([
    ["COLLECTED", collected],
    ["CANCELLED", cancelled],
    ["EXPIRED", expired],
  ])("is rejected on a %s order", (_status, make) => {
    rejected(acknowledge(make(), at(seconds(200)), customer), "order_closed");
  });
});

// ---------------------------------------------------------------- collect and its 2-minute undo

describe("collect", () => {
  it("closes a READY order", () => {
    const result = ok(collect(ready(), at(seconds(60)), staff));
    expect(result.state.status).toBe("COLLECTED");
    expect(result.state.collectedAt).toEqual(at(seconds(60)));
    expect(result.state.closedAt).toEqual(at(seconds(60)));
    expect(result.outbox).toEqual({ kind: "order.collected" });
  });

  it("works whether or not the customer acknowledged", () => {
    const acked = ok(acknowledge(ready(), at(seconds(5)), customer)).state;
    expect(ok(collect(acked, at(seconds(60)), staff)).state.status).toBe("COLLECTED");
  });

  it("is rejected while WAITING, including during a pending READY", () => {
    rejected(collect(waiting(), at(1000), staff), "not_ready");
    rejected(collect(pending(), at(1000), staff), "not_ready");
  });

  it.each([
    ["COLLECTED", collected],
    ["CANCELLED", cancelled],
    ["EXPIRED", expired],
  ])("is rejected on a %s order", (_status, make) => {
    rejected(collect(make(), at(seconds(200)), staff), "order_closed");
  });
});

describe("undoCollect: COLLECTED -> READY for 2 minutes", () => {
  // collected() is collected at T0 + 60 s, so its window ends at T0 + 180 s
  const collectedAt = seconds(60);

  it("reopens the order at 1:59 and the customer page simply reopens", () => {
    const result = ok(undoCollect(collected(), at(collectedAt + seconds(119)), staff));
    expect(result.state.status).toBe("READY");
    expect(result.state.collectedAt).toBeNull();
    expect(result.state.closedAt).toBeNull();
    expect(result.event).toEqual({
      type: "collected_undone",
      actor: staff,
      at: at(collectedAt + seconds(119)),
      payload: {},
    });
    expect(result.outbox).toEqual({ kind: "order.reopened" });
  });

  it("keeps the original ready time and acknowledgement", () => {
    const acked = ok(acknowledge(ready(), at(seconds(5)), customer)).state;
    const done = ok(collect(acked, at(collectedAt), staff)).state;
    const reopened = ok(undoCollect(done, at(collectedAt + 1000), staff)).state;
    expect(reopened.readyAt).toEqual(at(3000));
    expect(reopened.acknowledgedAt).toEqual(at(seconds(5)));
  });

  it("works at 1:59.999", () => {
    expect(ok(undoCollect(collected(), at(collectedAt + 119_999), staff)).state.status).toBe(
      "READY",
    );
  });

  it("is rejected at exactly 2:00", () => {
    rejected(undoCollect(collected(), at(collectedAt + 120_000), staff), "undo_window_closed");
  });

  it("is rejected at 2:01", () => {
    rejected(undoCollect(collected(), at(collectedAt + seconds(121)), staff), "undo_window_closed");
  });

  it.each([
    ["WAITING", waiting],
    ["READY", ready],
  ])("is rejected on a %s order", (_status, make) => {
    rejected(undoCollect(make(), at(seconds(10)), staff), "not_collected");
  });

  it.each([
    ["CANCELLED", cancelled],
    ["EXPIRED", expired],
  ])("is rejected on a %s order: only COLLECTED has an undo", (_status, make) => {
    rejected(undoCollect(make(), at(seconds(10)), staff), "not_collected");
  });
});

// ---------------------------------------------------------------- cancel: confirmed, never undone

describe("cancel", () => {
  it("requires an explicit confirmation: it is the one action with a dialog", () => {
    rejected(cancel(waiting(), T0, staff, { confirmed: false }), "confirmation_required");
  });

  it("cancels a WAITING order and tells the customer at once", () => {
    const result = ok(
      cancel(waiting(), at(1000), staff, { confirmed: true, reason: "out_of_stock" }),
    );
    expect(result.state.status).toBe("CANCELLED");
    expect(result.state.cancelledAt).toEqual(at(1000));
    expect(result.state.closedAt).toEqual(at(1000));
    expect(result.event).toEqual({
      type: "cancelled",
      actor: staff,
      at: at(1000),
      payload: { reason: "out_of_stock" },
    });
    expect(result.outbox).toEqual({ kind: "order.cancelled" });
  });

  it("records 'other' when staff give no reason", () => {
    expect(ok(cancel(waiting(), T0, staff, { confirmed: true })).event.payload).toEqual({
      reason: "other",
    });
  });

  it("offers a fixed list of reasons: translatable, and never free text that could hold personal data", () => {
    expect(CANCEL_REASONS).toEqual(["out_of_stock", "kitchen_closed", "order_problem", "other"]);
  });

  it("cancels during a pending READY and drops the pending field, so the job cannot commit", () => {
    const { state } = ok(cancel(pending(), at(1000), staff, { confirmed: true }));
    expect(state.status).toBe("CANCELLED");
    expect(state.readyPendingUntil).toBeNull();
    rejected(commitReady(state, at(3000), system), "not_pending");
  });

  it("cancels a READY order", () => {
    expect(ok(cancel(ready(), at(seconds(10)), staff, { confirmed: true })).state.status).toBe(
      "CANCELLED",
    );
  });

  it("has no undo: nothing can take a CANCELLED order out of CANCELLED", () => {
    const c = cancelled();
    const later = at(seconds(5));
    rejected(undoReady(c, later, staff), "order_closed");
    rejected(undoCollect(c, later, staff), "not_collected");
    rejected(requestReady(c, later, staff), "order_closed");
    rejected(commitReady(c, later, system), "not_pending");
    rejected(acknowledge(c, later, customer), "order_closed");
    rejected(collect(c, later, staff), "order_closed");
    rejected(cancel(c, later, staff, { confirmed: true }), "order_closed");
    rejected(expire(c, later, system), "order_closed");
  });

  it.each([
    ["COLLECTED", collected],
    ["EXPIRED", expired],
  ])("is rejected on a %s order", (_status, make) => {
    rejected(cancel(make(), at(seconds(200)), staff, { confirmed: true }), "order_closed");
  });
});

// ---------------------------------------------------------------- expire at auto-close

describe("expire", () => {
  it("closes a WAITING order at the branch's auto-close time without alerting anyone", () => {
    const result = ok(expire(waiting(), at(seconds(3600)), system));
    expect(result.state.status).toBe("EXPIRED");
    expect(result.state.closedAt).toEqual(at(seconds(3600)));
    expect(result.event.type).toBe("expired");
    expect(result.outbox).toEqual({ kind: "order.expired" });
  });

  it("closes a READY order that was never collected", () => {
    expect(ok(expire(ready(), at(seconds(3600)), system)).state.status).toBe("EXPIRED");
  });

  it("drops a pending READY so it can never commit after closing", () => {
    const { state } = ok(expire(pending(), at(1000), system));
    expect(state.readyPendingUntil).toBeNull();
    rejected(commitReady(state, at(3000), system), "not_pending");
  });

  it.each([
    ["COLLECTED", collected],
    ["CANCELLED", cancelled],
    ["EXPIRED", expired],
  ])("is rejected on a %s order", (_status, make) => {
    rejected(expire(make(), at(seconds(200)), system), "order_closed");
  });
});

// ---------------------------------------------------------------- "The customer never came"

describe("notCollected: staff close a READY order nobody came for", () => {
  it("ends like auto-close, never as COLLECTED, and the event names the staff member", () => {
    const result = ok(notCollected(ready(), at(seconds(900)), staff));
    expect(result.state.status).toBe("EXPIRED");
    expect(result.state.collectedAt).toBeNull();
    expect(result.state.closedAt).toEqual(at(seconds(900)));
    expect(result.event).toEqual({
      type: "expired",
      actor: staff,
      at: at(seconds(900)),
      payload: {},
    });
    expect(result.outbox).toEqual({ kind: "order.expired" });
  });

  it("works on an 'On the way' order: they said so, and still never came", () => {
    const acked = ok(acknowledge(ready(), at(seconds(5)), customer)).state;
    expect(ok(notCollected(acked, at(seconds(900)), staff)).state.status).toBe("EXPIRED");
  });

  it("is rejected while the food isn't ready, also in the 3-second window", () => {
    rejected(notCollected(waiting(), at(seconds(10)), staff), "not_ready");
    rejected(notCollected(pending(), at(1000), staff), "not_ready");
  });

  it.each([
    ["COLLECTED", collected],
    ["CANCELLED", cancelled],
    ["EXPIRED", expired],
  ])("is rejected on a %s order", (_status, make) => {
    rejected(notCollected(make(), at(seconds(200)), staff), "order_closed");
  });

  it.each([
    ["a customer", customer],
    ["the system", system],
    ["a POS", { kind: "pos" } as Actor],
  ])("can only be done by staff, never %s", (_who, actor) => {
    rejected(notCollected(ready(), at(seconds(900)), actor), "staff_only");
  });
});

// ---------------------------------------------------------------- recall ("Not ready yet")

describe("recall: READY -> WAITING until COLLECTED", () => {
  /** READY committed at T0 + 3 s, recalled at T0 + 60 s. */
  const recalled = (): OrderState => ok(recall(ready(), at(seconds(60)), staff)).state;

  /** Recalled, then READY tapped again at T0 + 90 s and committed 3 s later. */
  const readyAgain = (): OrderState => {
    const tapped = ok(requestReady(recalled(), at(seconds(90)), staff)).state;
    return ok(commitReady(tapped, at(seconds(93)), system)).state;
  };

  it("takes a READY order back to WAITING and tells customers in the same transaction", () => {
    const result = ok(recall(ready(), at(seconds(60)), staff));
    expect(result.state.status).toBe("WAITING");
    expect(result.state.readyAt).toBeNull();
    expect(result.state.recalledAt).toEqual(at(seconds(60)));
    expect(result.event).toEqual({
      type: "ready_recalled",
      actor: staff,
      at: at(seconds(60)),
      payload: { cycle: 1 },
    });
    expect(result.outbox).toEqual({ kind: "order.recalled" });
  });

  it("works before the customer acknowledged", () => {
    expect(ok(recall(ready(), at(seconds(10)), staff)).state.acknowledgedAt).toBeNull();
  });

  it("works on an 'On the way' order and clears acknowledged_at", () => {
    const acked = ok(acknowledge(ready(), at(seconds(5)), customer)).state;
    const { state } = ok(recall(acked, at(seconds(20)), staff));
    expect(state.acknowledgedAt).toBeNull();
    expect(isOnTheWay(state)).toBe(false);
  });

  it("is not the 3-second undo: it works long after the window, which stays closed", () => {
    rejected(undoReady(ready(), at(seconds(600)), staff), "already_sent");
    expect(ok(recall(ready(), at(seconds(600)), staff)).state.status).toBe("WAITING");
  });

  it("READY again starts a new alert cycle, so the second alert is not blocked as a duplicate", () => {
    const tapped = ok(requestReady(recalled(), at(seconds(90)), staff)).state;
    const result = ok(commitReady(tapped, at(seconds(93)), system));
    expect(result.state.status).toBe("READY");
    expect(result.state.readyCycle).toBe(2);
    expect(result.state.readyAt).toEqual(at(seconds(93)));
    expect(result.state.recalledAt).toBeNull();
    expect(result.event.payload).toEqual({ cycle: 2 });
    expect(result.outbox).toEqual({ kind: "order.ready" });
  });

  it("the second READY keeps the same 3-second undo window", () => {
    const tapped = ok(requestReady(recalled(), at(seconds(90)), staff)).state;
    expect(tapped.status).toBe("WAITING");
    expect(tapped.readyPendingUntil).toEqual(at(seconds(93)));
    expect(ok(undoReady(tapped, at(seconds(91)), staff)).state.readyCycle).toBe(1);
  });

  it("a second recall names the cycle it takes back", () => {
    expect(ok(recall(readyAgain(), at(seconds(120)), staff)).event.payload).toEqual({ cycle: 2 });
  });

  it("is rejected on a WAITING order: nothing was announced", () => {
    rejected(recall(waiting(), at(seconds(10)), staff), "not_ready");
    rejected(recall(recalled(), at(seconds(70)), staff), "not_ready");
  });

  it("is rejected during the pending READY window, where undo is the action", () => {
    rejected(recall(pending(), at(1000), staff), "not_ready");
    expect(ok(undoReady(pending(), at(1000), staff)).state.readyPendingUntil).toBeNull();
  });

  it.each([
    ["COLLECTED", collected],
    ["CANCELLED", cancelled],
    ["EXPIRED", expired],
  ])("is rejected on a %s order", (_status, make) => {
    rejected(recall(make(), at(seconds(70)), staff), "order_closed");
  });

  it("works again once COLLECTED is undone, without starting a new cycle", () => {
    const reopened = ok(undoCollect(collected(), at(seconds(90)), staff)).state;
    expect(reopened.readyCycle).toBe(1);
    expect(ok(recall(reopened, at(seconds(100)), staff)).state.status).toBe("WAITING");
  });

  it.each([
    ["a customer", customer],
    ["the system", system],
    ["a POS", { kind: "pos" } as Actor],
  ])("can only be done by staff, never %s", (_who, actor) => {
    rejected(recall(ready(), at(seconds(60)), actor), "staff_only");
  });

  it("customers see Preparing with the 'needs a little more time' message, until READY again", () => {
    expect(customerView(recalled())).toEqual({
      status: "WAITING",
      acknowledged: false,
      recalled: true,
    });
    expect(customerView(readyAgain()).recalled).toBe(false);
  });

  it("staff see the card back in Waiting with a 'Recalled' tag", () => {
    expect(staffView(recalled())).toEqual({
      status: "WAITING",
      readyPendingUntil: null,
      onTheWay: false,
      recalled: true,
    });
  });

  it("a recalled order can still be cancelled or expire", () => {
    expect(ok(cancel(recalled(), at(seconds(70)), staff, { confirmed: true })).state.status).toBe(
      "CANCELLED",
    );
    expect(ok(expire(recalled(), at(seconds(3600)), system)).state.status).toBe("EXPIRED");
  });
});

// ---------------------------------------------------------------- purity

describe("purity", () => {
  it("never mutates the order it is given", () => {
    const before = pending();
    const snapshot = structuredClone(before);
    commitReady(before, at(3000), system);
    undoReady(before, at(1000), staff);
    cancel(before, at(1000), staff, { confirmed: true });
    expect(before).toEqual(snapshot);

    const announced = ready();
    const announcedSnapshot = structuredClone(announced);
    recall(announced, at(seconds(60)), staff);
    expect(announced).toEqual(announcedSnapshot);
  });
});
