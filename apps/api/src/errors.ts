// One error format for every endpoint (Blueprint §7): { code, message }, plus a few
// machine-readable fields where the client needs them (e.g. readyPendingUntil).
import type { TransitionErrorCode } from "@ordorago/shared/orders";

export type ErrorCode =
  | "invalid_request"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "slug_taken"
  | "default_locale_not_offered"
  | "rate_limited"
  | "plan_needed"
  | "not_a_logo"
  | "internal_error"
  | "number_out_of_format"
  | "order_qr_unavailable"
  | "ticket_expired"
  | "scan_expired"
  | "already_started"
  // Web push (Task 15): off without an encryption key; a phone following too many orders
  | "push_unavailable"
  | "too_many_orders"
  // Staff PINs and cancelling on a shared tablet (Task 17b)
  | "pin_required"
  | "pin_wrong"
  | "pin_locked"
  | "pin_taken"
  | "code_unknown"
  | "try_again"
  // Too many new customer orders on one branch in a minute (decision 39)
  | "branch_busy"
  // Manager invitations (Task 18c)
  | "already_member"
  | "already_invited"
  | "invitations_limit"
  | "invitation_unusable"
  | "wrong_account"
  // A restaurant ORDORAGO has not approved yet (decision 49)
  | "restaurant_pending"
  | "restaurant_paused"
  | "details_changed"
  | "email_failed"
  // One account owns at most 3 organizations (Task 19g)
  | "organizations_limit"
  // Only a collected order can be rated, for a day (review links task)
  | "not_ratable"
  // Card payments (decision 71)
  | "amount_changed"
  | "already_refunded"
  | "other_name"
  | "open_orders"
  | "payments_off"
  | "payments_unavailable"
  | "already_paying"
  | "not_added"
  // Scan first (decision 91)
  | "arrival_gone"
  | "number_taken"
  | "undo_window_over"
  | "not_scan_first"
  | "place_needed"
  | "too_far"
  | "terms_changed"
  | "bad_signature"
  // Refusals from the order state machine (409), passed through as they are
  | TransitionErrorCode;

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: ErrorCode;
  readonly extra: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: ErrorCode,
    message: string,
    extra: Record<string, unknown> = {},
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.extra = extra;
  }
}

export const notFound = (what = "Not found") => new ApiError(404, "not_found", what);
export const forbidden = () =>
  new ApiError(403, "forbidden", "Your role does not allow this action.");

/** Postgres unique violation (23505), as wrapped by Drizzle. */
export function isUniqueViolation(error: unknown): boolean {
  const cause = (error as { cause?: { code?: string } })?.cause;
  return cause?.code === "23505";
}
