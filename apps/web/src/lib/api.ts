// Browser-side calls to the ORDORAGO API. The session cookie is HttpOnly and sent with
// credentials: "include"; the API only accepts this web app's origin (CORS).

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** The API's extra fields, e.g. attemptsLeft or retryAfterSeconds. */
  readonly details: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details: Record<string, unknown> = {},
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function api<T>(
  path: string,
  options: { method?: "GET" | "POST" | "PATCH"; body?: unknown; locale?: string } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.locale) headers["accept-language"] = options.locale;
  const response = await fetch(`${API_URL}${path}`, {
    method: options.method ?? "GET",
    credentials: "include",
    headers,
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  const data: unknown = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const { code = "unknown", message = "" } = (data ?? {}) as { code?: string; message?: string };
    throw new ApiError(response.status, code, message);
  }
  return data as T;
}
