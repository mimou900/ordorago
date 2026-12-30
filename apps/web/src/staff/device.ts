// The shared tablet's key and its calls to the API (Task 17). The key is sent as
// `Authorization: Device <key>`, never as a cookie, and only to the API.
import { API_URL, ApiError } from "@/lib/api";

const KEY_STORAGE = "ordorago:device-key";

/** The device key saved on this tablet, or null (private mode, never set up, cleared). */
export function savedKey(): string | null {
  try {
    return window.localStorage.getItem(KEY_STORAGE);
  } catch {
    return null;
  }
}

export function saveKey(key: string): boolean {
  try {
    window.localStorage.setItem(KEY_STORAGE, key);
    return window.localStorage.getItem(KEY_STORAGE) === key;
  } catch {
    return false;
  }
}

export function forgetKey() {
  try {
    window.localStorage.removeItem(KEY_STORAGE);
  } catch {
    // nothing saved
  }
}

export const deviceHeaders = (key: string) => ({ authorization: `Device ${key}` });

/** A call to the API as this device. Throws ApiError with the API's code on refusal. */
export async function deviceApi<T>(
  key: string,
  path: string,
  options: { method?: "GET" | "POST"; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = deviceHeaders(key);
  if (options.body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(`${API_URL}${path}`, {
    method: options.method ?? "GET",
    headers,
    cache: "no-store",
    // The key is the credential: no cookies needed or sent
    credentials: "omit",
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const details = (data ?? {}) as Record<string, unknown> & { code?: string; message?: string };
    throw new ApiError(response.status, details.code ?? "unknown", details.message ?? "", details);
  }
  return data as T;
}

export type DeviceMode = "queue" | "counter" | "order_qr";

/** The page each kind of device belongs on. */
export const screenPath = (mode: DeviceMode) =>
  mode === "counter" ? "/staff/counter" : mode === "order_qr" ? "/staff/order-qr" : "/staff";

export interface DeviceInfo {
  device: { id: string; name: string; mode: DeviceMode };
  /** The printed code's address, /r/<code>; absent from an older API. */
  counterCode?: string;
  branch: {
    id: string;
    name: string;
    pickupText: string;
    settings: {
      numberFormat:
        | { kind: "range"; min: number; max: number }
        | { kind: "prefix"; prefix: string; digits: number };
      languages: string[];
      /** "first": customers scan first and the counter accepts them (decision 91). */
      counter?: string;
    };
  };
}
