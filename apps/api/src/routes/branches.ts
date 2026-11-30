import { ensureCounterCode, eq, inArray, schema, type Database } from "@ordorago/db";
import { branchSettingsSchema, branchUpdateSchema } from "@ordorago/shared/schemas";

import type { FastifyInstance, onRequestHookHandler } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { canEditBranch, canSeeBranch } from "../authz.ts";
import { ApiError, forbidden, isUniqueViolation, notFound } from "../errors.ts";
import { callerOf } from "../session.ts";

type BranchRow = typeof schema.branches.$inferSelect;

/** What the API returns for a branch: no internal timestamps. */
export const toBranchDto = (b: BranchRow) => ({
  id: b.id,
  orgId: b.orgId,
  name: b.name,
  slug: b.slug,
  timezone: b.timezone,
  defaultLocale: b.defaultLocale,
  pickupText: b.pickupText,
  logoUrl: b.logoUrl,
  settings: b.settings,
});

const params = z.object({ branchId: z.uuid() });

export function branchRoutes(
  app: FastifyInstance,
  deps: { db: Database; signedIn: onRequestHookHandler },
) {
  const { db, signedIn } = deps;
  const r = app.withTypeProvider<ZodTypeProvider>();

  const loadBranch = async (branchId: string) =>
    (await db.select().from(schema.branches).where(eq(schema.branches.id, branchId)))[0];

  /** Branches the caller may act on: all of an owner's, a manager's or staff's assigned ones. */
  r.get("/v1/branches", { onRequest: signedIn }, async (request) => {
    const caller = callerOf(request);
    const orgIds = caller.memberships.map((m) => m.orgId);
    if (orgIds.length === 0) return [];
    const rows = await db
      .select()
      .from(schema.branches)
      .where(inArray(schema.branches.orgId, orgIds));
    return rows.filter((b) => canSeeBranch(caller.memberships, b)).map(toBranchDto);
  });

  r.get("/v1/branches/:branchId", { onRequest: signedIn, schema: { params } }, async (request) => {
    const caller = callerOf(request);
    const branch = await loadBranch(request.params.branchId);
    if (!branch || !canSeeBranch(caller.memberships, branch)) throw notFound("Branch not found.");
    // The stand's code, for the printable QR stand (Task 18b); public, as it is printed
    return { ...toBranchDto(branch), counterCode: await ensureCounterCode(db, branch.id) };
  });

  /** Owners on any branch of their organization, managers on their own branches. */
  r.patch(
    "/v1/branches/:branchId",
    { onRequest: signedIn, schema: { params, body: branchUpdateSchema } },
    async (request) => {
      const caller = callerOf(request);
      const branch = await loadBranch(request.params.branchId);
      if (!branch || !canSeeBranch(caller.memberships, branch)) throw notFound("Branch not found.");
      if (!canEditBranch(caller.memberships, branch)) throw forbidden();

      const { settings: settingsUpdate, ...fields } = request.body;
      // Validate the merged result as a whole, so the stored settings are always complete
      const settings = branchSettingsSchema.parse({ ...branch.settings, ...settingsUpdate });
      const defaultLocale = fields.defaultLocale ?? branch.defaultLocale;
      if (!(settings.languages as string[]).includes(defaultLocale)) {
        throw new ApiError(
          400,
          "default_locale_not_offered",
          "The default language must stay one of the branch's languages.",
        );
      }

      try {
        const [updated] = (await db
          .update(schema.branches)
          .set({ ...fields, settings, updatedAt: new Date() })
          .where(eq(schema.branches.id, branch.id))
          .returning()) as [BranchRow];
        return toBranchDto(updated);
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ApiError(409, "slug_taken", "This address is already used by another branch.");
        }
        throw error;
      }
    },
  );
}
