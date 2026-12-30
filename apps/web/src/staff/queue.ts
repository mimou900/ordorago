// The staff queue's rules, free of React and the network so they can be tested alone
// (docs/design/staff-and-counter.html frames S1 and S2).
import {
  nextOrderNumber,
  parseOrderNumber,
  type NumberFormat,
} from "@ordorago/shared/number-format";

/** An order as the API's staff endpoints send it (toStaffOrderDto). */
export interface StaffOrder {
  id: string;
  number: string;
  status: "WAITING" | "READY" | "COLLECTED" | "CANCELLED" | "EXPIRED";
  createdAt: string;
  readyPendingUntil: string | null;
  readyAt: string | null;
  acknowledgedAt: string | null;
  collectedAt: string | null;
  onTheWay: boolean;
  recalled: boolean;
  /** Whether a phone follows it (decision 63); absent from an older API. */
  scan?: "waiting" | "scanned" | "skipped" | "confirmed";
  /** Its phone follows it, but nobody touched it: browsers keep such a page quiet. */
  silent?: boolean;
  /** When it was collected, cancelled or expired (history). */
  closedAt: string | null;
}

export const isOpen = (o: StaffOrder) => o.status === "WAITING" || o.status === "READY";

/** An unscanned order is offered to a scan for this long (SCAN_OFFER_MS in shared/scan). */
const SCAN_OFFER_MS = 3 * 60_000;

/** The orders the printed code points at now, newest last. */
export const waitingForScan = (orders: readonly StaffOrder[], now: number): StaffOrder[] =>
  orders.filter(
    (o) =>
      o.status === "WAITING" &&
      o.readyPendingUntil === null &&
      o.scan === "waiting" &&
      now - Date.parse(o.createdAt) < SCAN_OFFER_MS,
  );

/** No phone follows it: its number has to be called. */
export const withoutPhone = (o: StaffOrder) => o.scan !== undefined && o.scan !== "confirmed";

/** Nothing will ring: no phone, or one that nobody touched (decision 91). */
export const callOut = (o: StaffOrder) => withoutPhone(o) || o.silent === true;

/** A phone that scanned first and waits at the counter. */
export interface Arrival {
  id: string;
  number: string;
  createdAt: string;
}
/** `receipts`: the till prints its own numbers, typed when a phone is accepted. */
export interface Arrivals {
  receipts: boolean;
  waiting: Arrival[];
}

/** Collected can be undone for 2 minutes (COLLECTED_UNDO_WINDOW_MS). */
export const COLLECTED_UNDO_MS = 120_000;

const byCreated = (a: StaffOrder, b: StaffOrder) =>
  a.createdAt === b.createdAt ? a.id.localeCompare(b.id) : a.createdAt.localeCompare(b.createdAt);

/**
 * Applies one change from the live stream: open orders are kept (newest version wins),
 * closed ones leave the queue. Oldest first, like the API's queue.
 */
export function applyOrder(orders: readonly StaffOrder[], order: StaffOrder): StaffOrder[] {
  const rest = orders.filter((o) => o.id !== order.id);
  return (isOpen(order) ? [...rest, order] : rest).sort(byCreated);
}

export interface Columns {
  waiting: StaffOrder[];
  ready: StaffOrder[];
  onTheWay: StaffOrder[];
}

/** Waiting (pending READY included: it is still WAITING), Ready, On the way. */
export function columns(orders: readonly StaffOrder[]): Columns {
  const result: Columns = { waiting: [], ready: [], onTheWay: [] };
  for (const o of orders) {
    if (o.status === "WAITING") result.waiting.push(o);
    else if (o.status === "READY") (o.onTheWay ? result.onTheWay : result.ready).push(o);
  }
  return result;
}

/** Whole minutes since `iso`, never negative. Real times only (CLAUDE.md rule 10). */
export const minutesSince = (iso: string, now: number) =>
  Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));

/** What the keypad's big button does for the number typed so far (frame S2). */
export type KeypadAction =
  | { kind: "empty" }
  | { kind: "invalid"; error: "out_of_range" | "too_long" }
  /** A WAITING order: READY. A number nobody connected to: create it and READY. */
  | { kind: "ready"; number: string; order: StaffOrder | null }
  /** Already inside its 3-second window: nothing to send, the card shows Undo. */
  | { kind: "pending"; number: string; order: StaffOrder }
  /** Already READY: the button becomes that order's next action, Collected. */
  | { kind: "collect"; number: string; order: StaffOrder };

/** The longest number the keypad accepts for this format, in digits. */
export const maxDigits = (format: NumberFormat) =>
  format.kind === "range" ? String(format.max).length : format.digits;

/** The number as shown in the keypad's display ("34", or "A34" with a prefix). */
export const displayNumber = (digits: string, format: NumberFormat) =>
  format.kind === "prefix" && digits ? `${format.prefix.toUpperCase()}${digits}` : digits;

export function keypadAction(
  digits: string,
  format: NumberFormat,
  orders: readonly StaffOrder[],
): KeypadAction {
  if (digits === "") return { kind: "empty" };
  const parsed = parseOrderNumber(displayNumber(digits, format), format);
  if (!parsed.ok) {
    return { kind: "invalid", error: parsed.error === "too_long" ? "too_long" : "out_of_range" };
  }
  const order = orders.find((o) => o.number === parsed.number && isOpen(o)) ?? null;
  if (order?.status === "READY") return { kind: "collect", number: parsed.number, order };
  if (order && order.readyPendingUntil) return { kind: "pending", number: parsed.number, order };
  return { kind: "ready", number: parsed.number, order };
}

/** How long the screen must be left alone before empty places close up. */
export const QUIET_MS = 1_500;

/**
 * No number moves under a finger (decision 64): a tile keeps its place while others come and
 * go. What left stays as an empty place (its id is no longer in `ids`), what is new goes to the
 * end. After a quiet moment the caller starts again from `ids`, which closes the empty places.
 */
export function keepPlaces(places: readonly string[], ids: readonly string[]): string[] {
  const known = new Set(places);
  return [...places, ...ids.filter((id) => !known.has(id))];
}

/** After this long an order is late, and the oldest late ones stand out. */
const LATE_MINUTES = 10;
const LATE_SHOWN = 4;

/** The late orders to point out: at most the four oldest, so amber keeps meaning something. */
export const lateOrders = (waiting: readonly StaffOrder[], now: number): ReadonlySet<string> =>
  new Set(
    waiting
      .filter((o) => o.readyPendingUntil === null)
      .slice(0, LATE_SHOWN)
      .filter((o) => minutesSince(o.createdAt, now) >= LATE_MINUTES)
      .map((o) => o.id),
  );

/** From here on a ready number says how long it has been waiting for its customer. */
const READY_SAID_MINUTES = 5;

/** Whole minutes a READY order has waited for its customer; null while that is still normal. */
export function readyMinutes(o: StaffOrder, now: number): number | null {
  const minutes = o.readyAt === null ? 0 : minutesSince(o.readyAt, now);
  return minutes >= READY_SAID_MINUTES ? minutes : null;
}

/** The number after the last one opened here; null before the first, or when all are taken. */
export const numberToAdd = (
  format: NumberFormat,
  last: string | null,
  orders: readonly StaffOrder[],
): string | null =>
  last === null
    ? null
    : nextOrderNumber(format, last, new Set(orders.filter(isOpen).map((o) => o.number)));
