// One error format for every endpoint (Blueprint §7): { code, message }.

export type ErrorCode =
  | "invalid_request"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "slug_taken"
  | "default_locale_not_offered"
  | "rate_limited"
  | "internal_error";

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: ErrorCode;

  constructor(statusCode: number, code: ErrorCode, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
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
