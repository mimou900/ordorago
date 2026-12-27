// The order state machine (CLAUDE.md rules 1, 2 and 12). Pure functions only: the caller
// passes `now`, persists the returned state, and writes the returned event and outbox
// message in ONE database transaction. Nothing here reads the clock or touches I/O.

export const ORDER_STATUSES = ["WAITING", "READY", "COLLECTED", "CANCELLED", "EXPIRED"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export type OrderSource = "customer" | "staff" | "pos";

/** The staff tap on READY is held this long on the server before it commits. */
export const READY_UNDO_WINDOW_MS = 3_000;
/** A COLLECTED order can be put back to READY for this long. */
export const COLLECTED_UNDO_WINDOW_MS = 120_000;

/**
 * Who made a change. Staff act either as a signed-in person (userId) or through a shared
 * device set up for the branch (deviceId, Task 17): both are staff to the state machine.
 */
export type Actor =
  | { kind: "staff"; userId: string }
  /** staffPinId: the person who unlocked this action with their PIN (cancelling). */
  | { kind: "staff"; deviceId: string; staffPinId?: string }
  | { kind: "customer" }
  | { kind: "pos" }
  | { kind: "system" };

export interface OrderState {
  number: string;
  source: OrderSource;
  status: OrderStatus;
  createdAt: Date;
  /** Set while a READY tap waits out its undo window. The order stays WAITING meanwhile. */
  readyPendingUntil: Date | null;
  readyAt: Date | null;
  /** "I'm coming". A timestamp on a READY order, never a status. */
  acknowledgedAt: Date | null;
  collectedAt: Date | null;
  cancelledAt: Date | null;
  /** When the order reached COLLECTED, CANCELLED or EXPIRED. Starts the 24 h data cleanup. */
  closedAt: Date | null;
  /**
   * How many times READY has committed. Each commit starts a new alert cycle, part of every
   * alert's idempotency key, so the READY after a recall is a new alert, not a duplicate.
   */
  readyCycle: number;
  /** Set by a recall ("Not ready yet"), cleared by the next READY. */
  recalledAt: Date | null;
}

export type OrderEventType =
  | "created"
  | "ready_requested"
  | "ready_undone"
  | "ready"
  | "ready_recalled"
  | "acknowledged"
  | "collected"
  | "collected_undone"
  | "cancelled"
  | "expired";

/** Becomes an `order_events` row: the audit log and the source of every metric. */
export interface OrderEvent {
  type: OrderEventType;
  actor: Actor;
  at: Date;
  payload: Record<string, unknown>;
}

/**
 * Becomes an outbox row, read only by the worker, which updates open pages and sends
 * alerts. `null` means nothing customer-facing changed (creation, the pending READY window).
 */
export interface OutboxMessage {
  kind:
    | "order.ready"
    | "order.recalled"
    | "order.acknowledged"
    | "order.collected"
    | "order.reopened"
    | "order.cancelled"
    | "order.expired";
}

export interface Transition {
  state: OrderState;
  event: OrderEvent;
  outbox: OutboxMessage | null;
}

export type TransitionErrorCode =
  | "order_closed"
  | "already_ready"
  | "ready_already_pending"
  | "nothing_to_undo"
  | "already_sent"
  | "not_pending"
  | "window_open"
  | "not_ready"
  | "already_acknowledged"
  | "not_collected"
  | "undo_window_closed"
  | "confirmation_required"
  | "staff_only";

export interface TransitionError {
  code: TransitionErrorCode;
  /** For `ready_already_pending`: when the existing window ends, so the tablet can show it. */
  pendingUntil?: Date;
}

export type TransitionResult =
  { ok: true; value: Transition } | { ok: false; error: TransitionError };

// ---------------------------------------------------------------- helpers

const CLOSED: ReadonlySet<OrderStatus> = new Set(["COLLECTED", "CANCELLED", "EXPIRED"]);

const isClosed = (order: OrderState) => CLOSED.has(order.status);

const fail = (
  code: TransitionErrorCode,
  extra?: Omit<TransitionError, "code">,
): TransitionResult => ({
  ok: false,
  error: { code, ...extra },
});

function succeed(
  state: OrderState,
  type: OrderEventType,
  actor: Actor,
  now: Date,
  outbox: OutboxMessage | null,
  payload: Record<string, unknown> = {},
): TransitionResult {
  return { ok: true, value: { state, event: { type, actor, at: now, payload }, outbox } };
}

// ---------------------------------------------------------------- transitions

/** Opening an order can never be refused, so it returns the transition directly. */
export function createOrder(input: {
  number: string;
  source: OrderSource;
  now: Date;
  actor: Actor;
}): Transition {
  const state: OrderState = {
    number: input.number,
    source: input.source,
    status: "WAITING",
    createdAt: input.now,
    readyPendingUntil: null,
    readyAt: null,
    acknowledgedAt: null,
    collectedAt: null,
    cancelledAt: null,
    closedAt: null,
    readyCycle: 0,
    recalledAt: null,
  };
  const event: OrderEvent = {
    type: "created",
    actor: input.actor,
    at: input.now,
    payload: { source: input.source },
  };
  return { state, event, outbox: null };
}

/** Staff tap on READY: opens the undo window. Nothing customer-facing is written. */
export function requestReady(order: OrderState, now: Date, actor: Actor): TransitionResult {
  if (isClosed(order)) return fail("order_closed");
  if (order.status === "READY") return fail("already_ready");
  if (order.readyPendingUntil) {
    return fail("ready_already_pending", { pendingUntil: order.readyPendingUntil });
  }
  const pendingUntil = new Date(now.getTime() + READY_UNDO_WINDOW_MS);
  return succeed(
    { ...order, readyPendingUntil: pendingUntil },
    "ready_requested",
    actor,
    now,
    null,
    {
      pendingUntil,
    },
  );
}

/** Undo inside the window. At or after the end of the window the alert counts as sent. */
export function undoReady(order: OrderState, now: Date, actor: Actor): TransitionResult {
  if (isClosed(order)) return fail("order_closed");
  if (order.status === "READY") return fail("already_sent");
  if (!order.readyPendingUntil) return fail("nothing_to_undo");
  if (now.getTime() >= order.readyPendingUntil.getTime()) return fail("already_sent");
  return succeed({ ...order, readyPendingUntil: null }, "ready_undone", actor, now, null);
}

/**
 * Run by the delayed job at `readyPendingUntil`. Commits only if the pending field is still
 * set, so an undo, a cancel, an expiry or a replayed job all turn into a no-op. Each commit
 * starts a new alert cycle; the event carries it so the worker can drop stale alerts.
 */
export function commitReady(order: OrderState, now: Date, actor: Actor): TransitionResult {
  if (!order.readyPendingUntil) return fail("not_pending");
  if (now.getTime() < order.readyPendingUntil.getTime()) return fail("window_open");
  const cycle = order.readyCycle + 1;
  return succeed(
    {
      ...order,
      status: "READY",
      readyAt: now,
      readyPendingUntil: null,
      readyCycle: cycle,
      recalledAt: null,
    },
    "ready",
    actor,
    now,
    { kind: "order.ready" },
    { cycle },
  );
}

/**
 * "Not ready yet": READY back to WAITING, any time before COLLECTED. Separate from the 3 s
 * undo, which happens before customers hear anything; a recall follows an alert they may
 * have seen, so the worker sends a correction to the channels that got it. No dialog: the
 * next READY simply alerts again (a new cycle). Branch membership is checked by the API.
 */
export function recall(order: OrderState, now: Date, actor: Actor): TransitionResult {
  if (actor.kind !== "staff") return fail("staff_only");
  if (isClosed(order)) return fail("order_closed");
  if (order.status !== "READY") return fail("not_ready");
  return succeed(
    { ...order, status: "WAITING", readyAt: null, acknowledgedAt: null, recalledAt: now },
    "ready_recalled",
    actor,
    now,
    { kind: "order.recalled" },
    { cycle: order.readyCycle },
  );
}

/** "I'm coming" from any phone following the order. The first one wins. */
export function acknowledge(order: OrderState, now: Date, actor: Actor): TransitionResult {
  if (isClosed(order)) return fail("order_closed");
  if (order.status !== "READY") return fail("not_ready");
  if (order.acknowledgedAt) return fail("already_acknowledged");
  return succeed({ ...order, acknowledgedAt: now }, "acknowledged", actor, now, {
    kind: "order.acknowledged",
  });
}

export function collect(order: OrderState, now: Date, actor: Actor): TransitionResult {
  if (isClosed(order)) return fail("order_closed");
  if (order.status !== "READY") return fail("not_ready");
  return succeed(
    { ...order, status: "COLLECTED", collectedAt: now, closedAt: now },
    "collected",
    actor,
    now,
    { kind: "order.collected" },
  );
}

/** COLLECTED back to READY within 2 minutes. The customer page simply reopens. */
export function undoCollect(order: OrderState, now: Date, actor: Actor): TransitionResult {
  if (order.status !== "COLLECTED" || !order.collectedAt) return fail("not_collected");
  if (now.getTime() - order.collectedAt.getTime() >= COLLECTED_UNDO_WINDOW_MS) {
    return fail("undo_window_closed");
  }
  return succeed(
    { ...order, status: "READY", collectedAt: null, closedAt: null },
    "collected_undone",
    actor,
    now,
    { kind: "order.reopened" },
  );
}

/**
 * Why staff cancelled. A fixed list, translated on the customer page, never free text:
 * typed text could not be translated and could carry personal data into the audit log.
 */
export const CANCEL_REASONS = ["out_of_stock", "kitchen_closed", "order_problem", "other"] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

/** The only staff action with a confirmation dialog, and the only one with no undo. */
export function cancel(
  order: OrderState,
  now: Date,
  actor: Actor,
  confirmation: { confirmed: boolean; reason?: CancelReason },
): TransitionResult {
  if (isClosed(order)) return fail("order_closed");
  if (!confirmation.confirmed) return fail("confirmation_required");
  const payload = { reason: confirmation.reason ?? "other" };
  return succeed(
    { ...order, status: "CANCELLED", readyPendingUntil: null, cancelledAt: now, closedAt: now },
    "cancelled",
    actor,
    now,
    { kind: "order.cancelled" },
    payload,
  );
}

/** At the branch's auto-close time. Drops any pending READY so it can never commit. */
export function expire(order: OrderState, now: Date, actor: Actor): TransitionResult {
  if (isClosed(order)) return fail("order_closed");
  return succeed(
    { ...order, status: "EXPIRED", readyPendingUntil: null, closedAt: now },
    "expired",
    actor,
    now,
    { kind: "order.expired" },
  );
}

/**
 * "The customer never came": staff close a READY order themselves instead of leaving it on the
 * screen until the auto-close time. The same end as auto-close, never COLLECTED, so the
 * collection times stay true; the event's actor says that staff did it.
 */
export function notCollected(order: OrderState, now: Date, actor: Actor): TransitionResult {
  if (actor.kind !== "staff") return fail("staff_only");
  if (isClosed(order)) return fail("order_closed");
  if (order.status !== "READY") return fail("not_ready");
  return expire(order, now, actor);
}

// ---------------------------------------------------------------- views

/** "On the way" column: READY with acknowledged_at set. */
export const isOnTheWay = (order: OrderState) =>
  order.status === "READY" && order.acknowledgedAt !== null;

/** What customer pages and the counter screen may see. The pending READY never appears. */
export function customerView(order: OrderState) {
  return {
    status: order.status,
    acknowledged: order.acknowledgedAt !== null,
    /** Shows "sorry, not ready yet" on the Preparing screen. */
    recalled: order.recalledAt !== null,
  };
}

/** What staff screens see, including the server's pending timestamp for the countdown. */
export function staffView(order: OrderState) {
  return {
    status: order.status,
    readyPendingUntil: order.readyPendingUntil,
    onTheWay: isOnTheWay(order),
    recalled: order.recalledAt !== null,
  };
}
