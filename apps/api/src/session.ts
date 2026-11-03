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

/**
 * onRequest hook for every signed-in route. Runs before body validation, so an anonymous
 * request gets 401 and learns nothing about what the endpoint expects.
 */
export function requireSignIn(auth: Auth, db: Database) {
  return async function signedIn(request: FastifyRequest) {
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
