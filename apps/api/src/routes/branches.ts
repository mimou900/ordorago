import { isDeepStrictEqual } from "node:util";
import {
  and,
  count,
  desc,
  ensureCounterCode,
  eq,
  gte,
  inArray,
  isNull,
  min,
  schema,
  sql,
  type Database,
} from "@ordorago/db";
import type { BranchLinks, BranchLinksUpdate } from "@ordorago/shared/links";
import { planState } from "@ordorago/shared/plan";
import { branchSettingsSchema, branchUpdateSchema } from "@ordorago/shared/schemas";
import { serviceDateFor } from "@ordorago/shared/service-date";
import type { FastifyInstance, onRequestHookHandler } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { canEditBranch, canEditOrganization, canSeeBranch } from "../authz.ts";
import { stillThere } from "../delete-restaurant.ts";
import { ApiError, forbidden, isUniqueViolation, notFound } from "../errors.ts";
import type { Arrivals } from "../arrivals.ts";
import type { Live } from "../live/index.ts";
import type { OrderQr } from "../order-qr.ts";
import { requireApprovedOrganization, reviewStatusOfBranch } from "../review.ts";
import { callerOf } from "../session.ts";

type BranchRow = typeof schema.branches.$inferSelect;

/** A branch's public links (review and social), by kind. */
export const linksOf = (b: BranchRow): BranchLinks => ({
  review: b.reviewUrl,
  instagram: b.instagramUrl,
  facebook: b.facebookUrl,
  tiktok: b.tiktokUrl,
  website: b.websiteUrl,
});

/** The columns a links update writes: only the kinds that were sent. */
function linkColumns(links: BranchLinksUpdate | undefined) {
  if (!links) return {};
  const columns: Partial<
    Pick<BranchRow, "reviewUrl" | "instagramUrl" | "facebookUrl" | "tiktokUrl" | "websiteUrl">
  > = {};
  if (links.review !== undefined) columns.reviewUrl = links.review;
  if (links.instagram !== undefined) columns.instagramUrl = links.instagram;
  if (links.facebook !== undefined) columns.facebookUrl = links.facebook;
  if (links.tiktok !== undefined) columns.tiktokUrl = links.tiktok;
  if (links.website !== undefined) columns.websiteUrl = links.website;
  return columns;
}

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
  links: linksOf(b),
  settings: b.settings,
  standPrintedAt: b.standPrintedAt?.toISOString() ?? null,
  liveAt: b.liveAt?.toISOString() ?? null,
});

const params = z.object({ branchId: z.uuid() });

/** Customers' private star ratings over this many days, for the owner. */
const RATINGS_DAYS = 30;

/** Open orders the owner's home shows of each kind. */
const OPEN_ON_HOME = 3;

export function branchRoutes(
  app: FastifyInstance,
  deps: {
    db: Database;
    signedIn: onRequestHookHandler;
    orderQr: OrderQr;
    live: Live;
    arrivals: Arrivals;
  },
) {
  const { db, signedIn, orderQr, live, arrivals } = deps;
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
    // Customers' private ratings (docs/design/review-links.html): only the average and count
    const [ratings] = await db
      .select({
        count: sql<number>`count(${schema.orders.rating})::int`,
        average: sql<number | null>`round(avg(${schema.orders.rating}), 1)::float8`,
      })
      .from(schema.orders)
      .where(
        sql`${schema.orders.branchId} = ${branch.id} and ${schema.orders.rating} is not null
          and ${schema.orders.ratedAt} > now() - make_interval(days => ${RATINGS_DAYS})`,
      );
    return {
      ...toBranchDto(branch),
      // No code before we checked the restaurant (decision 79)
      counterCode:
        (await reviewStatusOfBranch(db, branch.id)) === "approved"
          ? await ensureCounterCode(db, branch.id)
          : null,
      ratings: {
        days: RATINGS_DAYS,
        count: ratings?.count ?? 0,
        average: ratings?.average ?? null,
      },
    };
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
      await requireApprovedOrganization(db, branch.orgId);

      const { settings: settingsUpdate, links, ...fields } = request.body;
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
        const updated = await db.transaction(async (tx) => {
          await stillThere(tx, branch.orgId);
          const [row] = (await tx
            .update(schema.branches)
            .set({ ...fields, ...linkColumns(links), settings, updatedAt: new Date() })
            .where(eq(schema.branches.id, branch.id))
            .returning()) as [BranchRow];
          return row;
        });
        // A code on the order QR screen may no longer fit the new settings. The settings are
        // saved either way: the screen also puts itself right within its next check
        if (settingsUpdate?.orderQr || settingsUpdate?.numberFormat || settingsUpdate?.counter) {
          await orderQr
            .settingsChanged(updated)
            .catch((error: unknown) =>
              request.log.error({ err: error }, "could not refresh the order QR screen"),
            );
        }
        // Staff screens show their list of phones, or not any more (decision 91)
        if (settingsUpdate?.orderQr || settingsUpdate?.counter || settingsUpdate?.numberFormat) {
          // The numbers on waiting phones no longer fit: their page scans again by itself
          const before = branchSettingsSchema.parse(branch.settings);
          const same = (["counter", "orderQr", "numberFormat"] as const).every((key) =>
            isDeepStrictEqual(before[key], settings[key]),
          );
          if (!same) await arrivals.closeAll(updated.id);
          await live.publishArrivals(updated.id);
        }
        return toBranchDto(updated);
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ApiError(409, "slug_taken", "This address is already used by another branch.");
        }
        throw error;
      }
    },
  );

  /**
   * A branch the caller may change (owner, or manager of it) in an approved restaurant; 404 or
   * 403 otherwise.
   */
  async function editableBranch(memberships: Parameters<typeof canSeeBranch>[0], id: string) {
    const branch = await loadBranch(id);
    if (!branch || !canSeeBranch(memberships, branch)) throw notFound("Branch not found.");
    if (!canEditBranch(memberships, branch)) throw forbidden();
    await requireApprovedOrganization(db, branch.orgId);
    return branch;
  }

  /**
   * "Before your first customer" on /owner (decision 88): where each of the three things stands,
   * from real data only. A tablet counts while it is not revoked; the test order is done once any
   * order here reached READY. All three done: the location is live since the last of them, so
   * the test order never counts for the plan. Nobody has to say so.
   */
  r.get(
    "/v1/branches/:branchId/setup",
    { onRequest: signedIn, schema: { params } },
    async (request) => {
      const branch = await editableBranch(callerOf(request).memberships, request.params.branchId);
      const [tablets] = await db
        .select({ n: count(), first: min(schema.devices.createdAt) })
        .from(schema.devices)
        .where(and(eq(schema.devices.branchId, branch.id), isNull(schema.devices.revokedAt)));
      const [ready] = await db
        .select({ first: min(schema.orders.readyAt) })
        .from(schema.orders)
        .where(eq(schema.orders.branchId, branch.id));
      const { standPrintedAt } = branch;
      let { liveAt } = branch;
      if (!liveAt && standPrintedAt && tablets?.first && ready?.first) {
        const last = Math.max(+standPrintedAt, +tablets.first, +ready.first);
        const [updated] = await db
          .update(schema.branches)
          // Two pages open at once: the first one's answer is kept
          .set({
            liveAt: sql`coalesce(${schema.branches.liveAt}, ${new Date(last).toISOString()}::timestamptz)`,
            updatedAt: new Date(),
          })
          .where(eq(schema.branches.id, branch.id))
          .returning({ liveAt: schema.branches.liveAt });
        liveAt = updated?.liveAt ?? null;
      }
      return {
        standPrintedAt: standPrintedAt?.toISOString() ?? null,
        tablets: tablets?.n ?? 0,
        testOrderReady: Boolean(ready?.first),
        liveAt: liveAt?.toISOString() ?? null,
      };
    },
  );

  /**
   * The owner's home: the newest open orders, and how many orders came in today, hour by hour
   * in the location's own time. Numbers only; nothing about customers.
   */
  r.get(
    "/v1/branches/:branchId/today",
    { onRequest: signedIn, schema: { params } },
    async (request) => {
      const branch = await editableBranch(callerOf(request).memberships, request.params.branchId);
      const today = and(
        eq(schema.orders.branchId, branch.id),
        eq(schema.orders.serviceDate, serviceDateFor(branch.timezone, new Date())),
      );
      const newest = (status: "WAITING" | "READY") =>
        db
          .select({ number: schema.orders.number })
          .from(schema.orders)
          .where(and(today, eq(schema.orders.status, status)))
          .orderBy(desc(status === "READY" ? schema.orders.readyAt : schema.orders.createdAt))
          .limit(OPEN_ON_HOME);
      const hour = sql<number>`extract(hour from ${schema.orders.createdAt} at time zone ${branch.timezone}::text)::int`;
      const [waiting, ready, open, hours] = await Promise.all([
        newest("WAITING"),
        newest("READY"),
        // How many are open in all: on a busy day the owner sees these, not three numbers
        db
          .select({ status: schema.orders.status, orders: count() })
          .from(schema.orders)
          .where(and(today, inArray(schema.orders.status, ["WAITING", "READY"])))
          .groupBy(schema.orders.status),
        db
          .select({ hour: hour.as("hour"), orders: count() })
          .from(schema.orders)
          .where(today)
          .groupBy(sql`1`)
          .orderBy(sql`1`),
      ]);
      return {
        waiting: waiting.map((o) => o.number),
        ready: ready.map((o) => o.number),
        open: {
          waiting: open.find((o) => o.status === "WAITING")?.orders ?? 0,
          ready: open.find((o) => o.status === "READY")?.orders ?? 0,
        },
        orders: hours.reduce((sum, h) => sum + h.orders, 0),
        hours,
      };
    },
  );

  /**
   * Orders that count for the plan (decision 64): once each, when a customer confirmed it, and
   * never the test orders from before opening. Today at this location, or this month in the
   * whole restaurant on Free.
   */
  r.get(
    "/v1/branches/:branchId/count",
    { onRequest: signedIn, schema: { params } },
    async (request) => {
      const { memberships } = callerOf(request);
      const branch = await editableBranch(memberships, request.params.branchId);
      // On Free it adds up every location, and the plan is the owner's to choose
      if (!canEditOrganization(memberships, branch.orgId)) throw forbidden();
      const now = new Date();
      const [org] = await db
        .select()
        .from(schema.organizations)
        .where(eq(schema.organizations.id, branch.orgId));
      const state = planState(org ?? { plan: "free", trialEndsAt: null }, now);
      const today = serviceDateFor(branch.timezone, now);
      const monthly = state.limit?.per === "month";
      const [row] = await db
        .select({ orders: count() })
        .from(schema.orders)
        .innerJoin(schema.branches, eq(schema.branches.id, schema.orders.branchId))
        .where(
          and(
            monthly
              ? and(
                  eq(schema.branches.orgId, branch.orgId),
                  gte(schema.orders.serviceDate, `${today.slice(0, 7)}-01`),
                )
              : and(eq(schema.orders.branchId, branch.id), eq(schema.orders.serviceDate, today)),
            gte(schema.orders.confirmedAt, schema.branches.liveAt),
          ),
        );
      return { orders: row?.orders ?? 0, ...state };
    },
  );

  /** The owner took their QR code: downloaded or printed. The first time is kept. */
  r.post(
    "/v1/branches/:branchId/stand-printed",
    { onRequest: signedIn, schema: { params } },
    async (request) => {
      const branch = await editableBranch(callerOf(request).memberships, request.params.branchId);
      const [updated] = (await db
        .update(schema.branches)
        .set({
          // The first press wins, even when two arrive at once
          standPrintedAt: sql`coalesce(${schema.branches.standPrintedAt}, now())`,
          updatedAt: new Date(),
        })
        .where(eq(schema.branches.id, branch.id))
        .returning()) as [BranchRow];
      return toBranchDto(updated);
    },
  );
}
