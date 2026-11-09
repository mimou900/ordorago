import { ensureCounterCode, inArray, schema, type Database } from "@ordorago/db";
import { branchCreateSchema, organizationCreateSchema } from "@ordorago/shared/schemas";
import type { FastifyInstance, onRequestHookHandler } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { canCreateBranch } from "../authz.ts";
import { ApiError, forbidden, isUniqueViolation, notFound } from "../errors.ts";
import { callerOf } from "../session.ts";
import { toBranchDto } from "./branches.ts";

export function organizationRoutes(
  app: FastifyInstance,
  deps: { db: Database; signedIn: onRequestHookHandler },
) {
  const { db, signedIn } = deps;
  const r = app.withTypeProvider<ZodTypeProvider>();

  /** Creates an organization; the caller becomes its owner. */
  r.post(
    "/v1/organizations",
    { onRequest: signedIn, schema: { body: organizationCreateSchema } },
    async (request, reply) => {
      const caller = callerOf(request);
      const org = await db.transaction(async (tx) => {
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
