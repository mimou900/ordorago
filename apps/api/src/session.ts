import { eq, schema, type Database } from "@ordorago/db";
import { fromNodeHeaders } from "better-auth/node";
import type { FastifyRequest } from "fastify";
import type { Auth } from "./auth.ts";
import type { Membership } from "./authz.ts";
import { ApiError } from "./errors.ts";

export interface Caller {
  userId: string;
  memberships: Membership[];
}

declare module "fastify" {
  interface FastifyRequest {
    caller: Caller | null;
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
  return async function signedIn(request: FastifyRequest) {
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
