// The few Stripe calls we make, over plain HTTPS: no SDK to keep up to date, and only what
// billing.ts needs. The secret key never leaves this file.
import { createHmac, timingSafeEqual } from "node:crypto";

type Value = string | number | boolean | null | undefined | Value[] | { [key: string]: Value };

/** Stripe's form encoding: a[b][0]=c. Leaves out undefined; null clears a field. */
export function formOf(params: Record<string, Value>): URLSearchParams {
  const form = new URLSearchParams();
  const add = (key: string, value: Value) => {
    if (value === undefined) return;
    if (value === null) form.append(key, "");
    else if (Array.isArray(value)) value.forEach((v, i) => add(`${key}[${i}]`, v));
    else if (typeof value === "object") {
      for (const [k, v] of Object.entries(value)) add(`${key}[${k}]`, v);
    } else form.append(key, String(value));
  };
  for (const [key, value] of Object.entries(params)) add(key, value);
  return form;
}

export class StripeError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  constructor(status: number, code: string | undefined, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface Stripe {
  get<T>(path: string, params?: Record<string, Value>): Promise<T>;
  /** The same key again gives the first answer: a retry never charges or creates twice. */
  post<T>(path: string, params?: Record<string, Value>, idempotencyKey?: string): Promise<T>;
  delete<T>(path: string): Promise<T>;
}

export function createStripe(options: { key: string; url: string }): Stripe {
  async function call<T>(method: string, path: string, body?: URLSearchParams, once?: string) {
    const query = method === "GET" && body?.size ? `?${body}` : "";
    const res = await fetch(`${options.url}/v1${path}${query}`, {
      method,
      headers: {
        authorization: `Bearer ${options.key}`,
        // Pinned: a new version at Stripe never changes what we read
        "stripe-version": "2025-03-31.basil",
        ...(once ? { "idempotency-key": once } : {}),
      },
      ...(method === "POST" ? { body: body ?? new URLSearchParams() } : {}),
      signal: AbortSignal.timeout(10_000),
    }).catch((error: unknown) => {
      throw new StripeError(504, (error as Error).name, "Stripe did not answer");
    });
    // A success we cannot read is a failure: its id would be missing later
    const answer = (await res.json().catch(() => (res.ok ? null : {}))) as {
      error?: { code?: string; type?: string; message?: string };
    } | null;
    if (!answer) throw new StripeError(502, "unreadable", "Stripe sent half an answer");
    if (!res.ok) {
      const { error } = answer;
      throw new StripeError(
        res.status,
        error?.code ?? error?.type,
        `Stripe ${method} ${path.split("/")[1]}: ${res.status} ${error?.code ?? error?.type ?? ""}`,
      );
    }
    return answer as T;
  }
  return {
    get: (path, params) => call("GET", path, params && formOf(params)),
    post: (path, params, once) => call("POST", path, params && formOf(params), once),
    delete: (path) => call("DELETE", path),
  };
}

const TOLERANCE_S = 5 * 60;

/** Stripe signed exactly these bytes, in the last five minutes. */
export function signedByStripe(
  body: Buffer,
  header: string | undefined,
  secret: string,
  now = new Date(),
): boolean {
  const parts = (header ?? "").split(",").map((p) => p.trim().split("=") as [string, string?]);
  const time = parts.find(([k]) => k === "t")?.[1] ?? "";
  if (!/^\d{1,12}$/.test(time)) return false;
  if (Math.abs(now.getTime() / 1000 - Number(time)) > TOLERANCE_S) return false;
  const expected = createHmac("sha256", secret).update(`${time}.`).update(body).digest();
  return parts.some(([k, v]) => {
    if (k !== "v1" || !v || !/^[0-9a-f]{64}$/.test(v)) return false;
    return timingSafeEqual(Buffer.from(v, "hex"), expected);
  });
}
