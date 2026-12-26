import {
  and,
  count,
  ensureCounterCode,
  eq,
  inArray,
  isNotNull,
  schema,
  sql,
  type Database,
} from "@ordorago/db";
import { lookSchema, type Look } from "@ordorago/shared/looks";
import { planState } from "@ordorago/shared/plan";
import {
  branchCreateSchema,
  organizationCreateSchema,
  organizationFixSchema,
} from "@ordorago/shared/schemas";
import type { FastifyInstance, FastifyRequest, onRequestHookHandler } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { canCreateBranch, canEditOrganization } from "../authz.ts";
import { isDeleted } from "../delete-restaurant.ts";
import { ApiError, forbidden, isUniqueViolation, notFound } from "../errors.ts";
import type { Mailer } from "../mailer.ts";
import { earlierRestaurant } from "../review.ts";
import { callerOf } from "../session.ts";
import { toBranchDto } from "./branches.ts";

/**
 * Organizations one account can own. Without a cap, one signed-in account could create
 * them without end, each with its own branches and per-organization limits. The app's
 * onboarding only offers the first one, so only direct API calls reach this.
 */
export const ORGANIZATIONS_PER_ACCOUNT = 3;

/** What they cook, for the pictures (decision 62). */
export const toLookDto = (
  o: Pick<typeof schema.organizations.$inferSelect, "foodKind" | "moreFoods" | "dish" | "tint">,
) => (o.foodKind ? { foodKind: o.foodKind, also: o.moreFoods, dish: o.dish, tint: o.tint } : null);

/** How a look is kept: the other foods have their own column. */
const lookColumns = ({ also = [], ...look }: Look) => ({ ...look, moreFoods: [...also] });

/** What the owner pages read about an organization, including where its review stands. */
const toOrganizationDto = (
  o: typeof schema.organizations.$inferSelect,
  role: string | undefined,
) => ({
  id: o.id,
  name: o.name,
  country: o.country,
  role,
  reviewStatus: o.reviewStatus,
  submittedAt: o.submittedAt?.toISOString() ?? null,
  reviewedAt: o.reviewedAt?.toISOString() ?? null,
  look: toLookDto(o),
  // The plan is between ORDORAGO and the owner
  ...(role === "owner"
    ? {
        plan: planState(o, new Date()),
        /** Had its free days already (decision 64), and has not said yet how to go on. */
        /** What we asked them to correct before we decide (decision 65). */
        fix: o.reviewStatus === "approved" ? [] : o.fixAsked,
        paused: o.pausedAt !== null,
        returning: o.plan === "new" && o.earlierOrgId !== null && o.newOwnerAt === null,
      }
    : {}),
});

export function organizationRoutes(
  app: FastifyInstance,
  deps: { db: Database; signedIn: onRequestHookHandler; mailer: Mailer },
) {
  const { db, signedIn, mailer } = deps;
  const r = app.withTypeProvider<ZodTypeProvider>();

  /** Tells ORDORAGO; a failed email must not undo the save (the admin page lists them too). */
  async function tellUs(
    request: FastifyRequest,
    org: typeof schema.organizations.$inferSelect,
    userId: string,
  ) {
    try {
      const [owner] = await db
        .select({ email: schema.user.email })
        .from(schema.user)
        .where(eq(schema.user.id, userId));
      await mailer.sendReviewRequest({
        orgId: org.id,
        name: org.name,
        country: org.country,
        address: org.address ?? "",
        websiteUrl: org.websiteUrl ?? "",
        phone: org.phone ?? "",
        companyNumber: org.companyNumber,
        returning: org.earlierOrgId !== null,
        ownerEmail: owner?.email ?? "",
      });
    } catch (error) {
      request.log.error({ err: error }, "could not send the review request");
    }
  }

  /**
   * Creates an organization with the details ORDORAGO checks; the caller becomes its owner,
   * up to the per-account limit. It starts "pending" (decision 49).
   */
  r.post(
    "/v1/organizations",
    { onRequest: signedIn, schema: { body: organizationCreateSchema } },
    async (request, reply) => {
      const caller = callerOf(request);
      const { look, ...details } = request.body;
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
          .values({
            ...details,
            ...(look ? lookColumns(look) : {}),
            companyNumber: details.companyNumber ?? null,
            plan: "new",
            earlierOrgId: await earlierRestaurant(tx, {
              ...details,
              companyNumber: details.companyNumber ?? null,
            }),
            reviewStatus: "pending",
            submittedAt: new Date(),
          })
          .returning()) as [typeof schema.organizations.$inferSelect];
        await tx
          .insert(schema.memberships)
          .values({ userId: caller.userId, orgId: created.id, role: "owner" });
        return created;
      });
      await tellUs(request, org, caller.userId);
      return reply.status(201).send(toOrganizationDto(org, "owner"));
    },
  );

  r.get("/v1/organizations", { onRequest: signedIn }, async (request) => {
    const caller = callerOf(request);
    const orgIds = caller.memberships.map((m) => m.orgId);
    if (orgIds.length === 0) return [];
    const orgs = await db
      .select()
      .from(schema.organizations)
      .where(inArray(schema.organizations.id, orgIds))
      .orderBy(schema.organizations.createdAt, schema.organizations.id);
    return orgs.map((o) =>
      toOrganizationDto(o, caller.memberships.find((m) => m.orgId === o.id)?.role),
    );
  });

  /** What the restaurant cooks (decision 62). Owners only; outsiders learn nothing (404). */
  r.patch(
    "/v1/organizations/:orgId",
    {
      onRequest: signedIn,
      schema: { params: z.object({ orgId: z.uuid() }), body: z.object({ look: lookSchema }) },
    },
    async (request) => {
      const { memberships } = callerOf(request);
      const { orgId } = request.params;
      const role = memberships.find((m) => m.orgId === orgId)?.role;
      if (!role) throw notFound("Organization not found.");
      if (!canEditOrganization(memberships, orgId)) throw forbidden();
      const [updated] = (await db
        .update(schema.organizations)
        .set({ ...lookColumns(request.body.look), updatedAt: new Date() })
        .where(eq(schema.organizations.id, orgId))
        .returning()) as [typeof schema.organizations.$inferSelect];
      return toOrganizationDto(updated, role);
    },
  );

  /**
   * A returning restaurant (decision 64) says how it goes on: on Free, or as a new owner, which
   * we look at when we check them. Owners only, and only while that question is open.
   */
  r.post(
    "/v1/organizations/:orgId/start",
    {
      onRequest: signedIn,
      schema: {
        params: z.object({ orgId: z.uuid() }),
        body: z.object({ as: z.enum(["free", "new-owner"]) }),
      },
    },
    async (request) => {
      const { memberships } = callerOf(request);
      const { orgId } = request.params;
      const role = memberships.find((m) => m.orgId === orgId)?.role;
      if (!role) throw notFound("Organization not found.");
      if (!canEditOrganization(memberships, orgId)) throw forbidden();
      const [updated] = await db
        .update(schema.organizations)
        .set({
          ...(request.body.as === "free" ? { plan: "free" as const } : { newOwnerAt: new Date() }),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(schema.organizations.id, orgId),
            eq(schema.organizations.plan, "new"),
            isNotNull(schema.organizations.earlierOrgId),
          ),
        )
        .returning();
      if (!updated) throw new ApiError(409, "already_started", "This is decided already.");
      return toOrganizationDto(updated, role);
    },
  );

  /**
   * The owner corrects what we asked for (decision 65) and it comes back to us. Only while we
   * wait for it, and only those fields: an approved restaurant can't change what we checked.
   */
  r.post(
    "/v1/organizations/:orgId/fix",
    {
      onRequest: signedIn,
      schema: { params: z.object({ orgId: z.uuid() }), body: organizationFixSchema },
    },
    async (request) => {
      const { memberships, userId } = callerOf(request);
      const { orgId } = request.params;
      if (!memberships.some((m) => m.orgId === orgId)) throw notFound("Organization not found.");
      if (!canEditOrganization(memberships, orgId)) throw forbidden();
      const updated = await db.transaction(async (tx) => {
        // Not while another account of the same restaurant is being decided
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext('review'))`);
        const [org] = await tx
          .select()
          .from(schema.organizations)
          .where(eq(schema.organizations.id, orgId))
          .for("update");
        if (!org || org.reviewStatus !== "pending" || org.fixAsked.length === 0) {
          throw new ApiError(409, "already_started", "There is nothing to correct now.");
        }
        const asked = Object.fromEntries(
          org.fixAsked.flatMap((f) => (request.body[f] ? [[f, request.body[f]]] : [])),
        );
        if (Object.keys(asked).length < org.fixAsked.length) {
          throw new ApiError(400, "invalid_request", "Fill in everything we asked for.");
        }
        const now = new Date();
        // A corrected number or address must not hide that they had their free days before
        const earlierOrgId =
          org.earlierOrgId ??
          (await earlierRestaurant(tx, org)) ??
          (await earlierRestaurant(tx, { ...org, ...asked }));
        const [row] = (await tx
          .update(schema.organizations)
          .set({ ...asked, earlierOrgId, fixAsked: [], submittedAt: now, updatedAt: now })
          .where(eq(schema.organizations.id, orgId))
          .returning()) as [typeof schema.organizations.$inferSelect];
        return row;
      });
      await tellUs(request, updated, userId);
      return toOrganizationDto(updated, "owner");
    },
  );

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
        // Once approved, the branch and its counter QR code exist together, so every branch can be
        // reached. Before that there is no code: decideReview() makes it (decision 79)
        const branch = await db.transaction(async (tx) => {
          const [org] = await tx
            .select({
              name: schema.organizations.name,
              address: schema.organizations.address,
              reviewStatus: schema.organizations.reviewStatus,
            })
            .from(schema.organizations)
            .where(eq(schema.organizations.id, orgId))
            // Approved at this very moment: one of the two makes the code
            .for("share");
          if (!org || isDeleted(org)) throw notFound("Organization not found.");
          const [created] = (await tx
            .insert(schema.branches)
            .values({ ...request.body, orgId })
            .returning()) as [typeof schema.branches.$inferSelect];
          if (org.reviewStatus === "approved") await ensureCounterCode(tx, created.id);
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
