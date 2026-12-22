import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull, lt, or, schema, type Database } from "@ordorago/db";
import { fromNodeHeaders } from "better-auth/node";
import type { FastifyRequest } from "fastify";
import type { Auth } from "./auth.ts";
import type { Membership } from "./authz.ts";
import { ApiError } from "./errors.ts";

export interface Caller {
  userId: string;
  memberships: Membership[];
}

/** A shared device acting with its own key (Task 17): one branch, no person named. */
export interface DeviceCaller {
  deviceId: string;
  branchId: string;
  mode: "queue" | "counter" | "order_qr";
}

declare module "fastify" {
  interface FastifyRequest {
    caller: Caller | null;
    device: DeviceCaller | null;
  }
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * onRequest hook for every signed-in route. Runs before body validation, so an anonymous
 * request gets 401 and learns nothing about what the endpoint expects.
 *
 * Writes must come from the web app itself (Origin header). Several staff actions have no
 * body, so no CORS preflight protects them; this check does, even if the web app and the
 * API ever share a parent domain, where SameSite cookies would no longer help.
 */
export function requireSignIn(auth: Auth, db: Database, webUrl: string) {
  const webOrigin = new URL(webUrl).origin;
  return async function signedIn(request: FastifyRequest): Promise<void> {
    if (!SAFE_METHODS.has(request.method) && request.headers.origin !== webOrigin) {
      throw new ApiError(403, "forbidden", "This request must come from the ORDORAGO app.");
    }
    const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
    if (!session) throw new ApiError(401, "unauthorized", "Sign in to continue.");
    const rows = await db
      .select()
      .from(schema.memberships)
      .where(eq(schema.memberships.userId, session.user.id));
    request.caller = {
      userId: session.user.id,
      memberships: rows.map((m) => ({ orgId: m.orgId, role: m.role, branchIds: m.branchIds })),
    };
  };
}

/** The caller set by requireSignIn. Throws if a route forgot the hook. */
export function callerOf(request: FastifyRequest): Caller {
  if (!request.caller) throw new ApiError(401, "unauthorized", "Sign in to continue.");
  return request.caller;
}

// ---------------------------------------------------------------- shared devices (Task 17)

/** A device key: 256 random bits, base64url (43 characters). Shown to the device once. */
export const newDeviceKey = () => randomBytes(32).toString("base64url");

/** Stored instead of the key. The key is random and long, so a plain SHA-256 is enough. */
export const hashDeviceKey = (key: string) => createHash("sha256").update(key).digest("hex");

const DEVICE_HEADER = /^Device ([A-Za-z0-9_-]{43})$/;
/** last_seen_at is written at most this often per device, not on every tap. */
const SEEN_EVERY_MS = 60_000;

type DeviceRow = typeof schema.devices.$inferSelect;

/** The device named by the Authorization header (any mode); 401 if unknown or revoked. */
async function deviceFrom(db: Database, request: FastifyRequest): Promise<DeviceRow> {
  const key = DEVICE_HEADER.exec(request.headers.authorization ?? "")?.[1];
  if (!key) throw new ApiError(401, "unauthorized", "Set up this device to continue.");
  const [device] = await db
    .select()
    .from(schema.devices)
    .where(and(eq(schema.devices.keyHash, hashDeviceKey(key)), isNull(schema.devices.revokedAt)));
  if (!device) throw new ApiError(401, "unauthorized", "Set up this device to continue.");
  const now = new Date();
  if (!device.lastSeenAt || now.getTime() - device.lastSeenAt.getTime() > SEEN_EVERY_MS) {
    // Best effort: Settings shows when each device was last used
    await db
      .update(schema.devices)
      .set({ lastSeenAt: now })
      .where(
        and(
          eq(schema.devices.id, device.id),
          or(
            isNull(schema.devices.lastSeenAt),
            lt(schema.devices.lastSeenAt, new Date(now.getTime() - SEEN_EVERY_MS)),
          ),
        ),
      )
      .catch((error: unknown) =>
        request.log.warn({ err: error }, "could not record device last seen"),
      );
  }
  return device;
}

/** onRequest hook for routes only a set-up device calls (GET /v1/device). */
export function requireDevice(db: Database) {
  return async function device(request: FastifyRequest): Promise<void> {
    const row = await deviceFrom(db, request);
    request.device = { deviceId: row.id, branchId: row.branchId, mode: row.mode };
  };
}

/**
 * onRequest hook for staff order routes: a shared queue device (`Authorization: Device
 * <key>`) or, without that header, a signed-in person (the usual cookie check).
 *
 * The device key travels in a header, never a cookie, so a cross-site page cannot make the
 * browser send it, and a request carrying it needs no Origin check. A custom header also
 * makes the browser ask the API first (CORS preflight), which only allows the web app.
 */
export function requireStaff(db: Database, signedIn: (request: FastifyRequest) => Promise<void>) {
  return async function staff(request: FastifyRequest): Promise<void> {
    if (request.headers.authorization === undefined) return signedIn(request);
    const row = await deviceFrom(db, request);
    // Counter and order QR screens face customers: they may not act on orders
    if (row.mode !== "queue") {
      throw new ApiError(403, "forbidden", "This device is a screen for customers.");
    }
    request.device = { deviceId: row.id, branchId: row.branchId, mode: row.mode };
  };
}
