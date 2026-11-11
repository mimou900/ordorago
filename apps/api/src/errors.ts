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
  | "internal_error"
  | "number_out_of_format"
  // Web push (Task 15): off without an encryption key; a few phones per order at most
  | "push_unavailable"
  | "too_many_subscriptions"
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
