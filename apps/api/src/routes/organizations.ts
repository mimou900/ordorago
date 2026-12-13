import { and, count, ensureCounterCode, eq, inArray, schema, type Database } from "@ordorago/db";
import { branchCreateSchema, organizationCreateSchema } from "@ordorago/shared/schemas";
import type { FastifyInstance, onRequestHookHandler } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { canCreateBranch } from "../authz.ts";
import { ApiError, forbidden, isUniqueViolation, notFound } from "../errors.ts";
import { callerOf } from "../session.ts";
import { toBranchDto } from "./branches.ts";

/**
 * Organizations one account can own. Without a cap, one signed-in account could create
 * them without end, each with its own branches and per-organization limits. The app's
 * onboarding only offers the first one, so only direct API calls reach this.
 */
export const ORGANIZATIONS_PER_ACCOUNT = 3;

export function organizationRoutes(
  app: FastifyInstance,
  deps: { db: Database; signedIn: onRequestHookHandler },
) {
  const { db, signedIn } = deps;
  const r = app.withTypeProvider<ZodTypeProvider>();

  /** Creates an organization; the caller becomes its owner, up to the per-account limit. */
  r.post(
    "/v1/organizations",
    { onRequest: signedIn, schema: { body: organizationCreateSchema } },
    async (request, reply) => {
      const caller = callerOf(request);
      const org = await db.transaction(async (tx) => {
        // Lock the caller's user row first, so requests sent at the same moment are counted
        // one after another instead of all seeing the same count
        await tx
          .select({ id: schema.user.id })
          .from(schema.user)
          .where(eq(schema.user.id, caller.userId))
          .for("update");
        const [owned] = await tx
          .select({ n: count() })
          .from(schema.memberships)
          .where(
            and(eq(schema.memberships.userId, caller.userId), eq(schema.memberships.role, "owner")),
          );
        if ((owned?.n ?? 0) >= ORGANIZATIONS_PER_ACCOUNT) {
          throw new ApiError(
            403,
            "organizations_limit",
            `One account can own at most ${ORGANIZATIONS_PER_ACCOUNT} organizations.`,
          );
        }
        const [created] = (await tx
          .insert(schema.organizations)
          .values(request.body)
          .returning()) as [typeof schema.organizations.$inferSelect];
        await tx
          .insert(schema.memberships)
          .values({ userId: caller.userId, orgId: created.id, role: "owner" });
        return created;
      });
      return reply
        .status(201)
        .send({ id: org.id, name: org.name, country: org.country, role: "owner" });
    },
  );

  r.get("/v1/organizations", { onRequest: signedIn }, async (request) => {
    const caller = callerOf(request);
    const orgIds = caller.memberships.map((m) => m.orgId);
    if (orgIds.length === 0) return [];
    const orgs = await db
      .select()
      .from(schema.organizations)
      .where(inArray(schema.organizations.id, orgIds));
    return orgs.map((o) => ({
      id: o.id,
      name: o.name,
      country: o.country,
      role: caller.memberships.find((m) => m.orgId === o.id)?.role,
    }));
  });

  /** Owners only. Someone outside the organization learns nothing about it (404). */
  r.post(
    "/v1/organizations/:orgId/branches",
    {
      onRequest: signedIn,
      schema: { params: z.object({ orgId: z.uuid() }), body: branchCreateSchema },
    },
    async (request, reply) => {
      const caller = callerOf(request);
      const { orgId } = request.params;
      if (!caller.memberships.some((m) => m.orgId === orgId)) {
        throw notFound("Organization not found.");
      }
      if (!canCreateBranch(caller.memberships, orgId)) throw forbidden();
      try {
        // The branch and its counter QR code exist together, so every branch can be reached
        const branch = await db.transaction(async (tx) => {
          const [created] = (await tx
            .insert(schema.branches)
            .values({ ...request.body, orgId })
            .returning()) as [typeof schema.branches.$inferSelect];
          await ensureCounterCode(tx, created.id);
          return created;
        });
        return reply.status(201).send(toBranchDto(branch));
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ApiError(409, "slug_taken", "This address is already used by another branch.");
        }
        throw error;
      }
    },
  );
}
