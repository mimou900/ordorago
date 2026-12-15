// Restaurant review (decision 49): a new restaurant waits as "pending" until ORDORAGO has
// checked it is real. Until then it cannot set up tablets or take orders; its owner can
// still set up locations and print the QR stand.
import { and, asc, eq, inArray, isNull, schema, type Database } from "@ordorago/db";
import { ApiError } from "./errors.ts";
import type { EmailLocale, Mailer } from "./mailer.ts";

export type ReviewStatus = (typeof schema.reviewStatus.enumValues)[number];

export const restaurantPending = () =>
  new ApiError(
    403,
    "restaurant_pending",
    "We're still checking this restaurant. Tablets and orders open once it's approved.",
  );

/** The review status of the organization a branch belongs to, or null for no such branch. */
export async function reviewStatusOfBranch(
  db: Database,
  branchId: string,
): Promise<ReviewStatus | null> {
  const [row] = await db
    .select({ status: schema.organizations.reviewStatus })
    .from(schema.branches)
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.branches.orgId))
    .where(eq(schema.branches.id, branchId));
  return row?.status ?? null;
}

/** Refuses anything that needs a checked restaurant (tablets, orders) at an unchecked one. */
export async function requireApprovedBranch(db: Database, branchId: string) {
  if ((await reviewStatusOfBranch(db, branchId)) !== "approved") throw restaurantPending();
}

/** The language of the review emails: the restaurant's country, else English. */
export const reviewLocale = (country: string): EmailLocale =>
  country === "LT" ? "lt" : country === "FR" ? "fr" : "en";

/**
 * Approves or rejects a restaurant and emails its owners. Returns null when there is no
 * such organization. Deciding again (e.g. approving after a rejection) is allowed.
 */
export async function decideReview(options: {
  db: Database;
  mailer: Mailer;
  webUrl: string;
  orgId: string;
  decision: "approved" | "rejected";
}) {
  const { db, mailer, webUrl, orgId, decision } = options;
  const now = new Date();
  const org = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(schema.organizations)
      .set({ reviewStatus: decision, reviewedAt: now, updatedAt: now })
      .where(eq(schema.organizations.id, orgId))
      .returning();
    // A rejected restaurant's tablets stop at once: no READY, stream or counter screen.
    // Approving again means setting tablets up again, on purpose.
    if (row && decision === "rejected") {
      const branchIds = tx
        .select({ id: schema.branches.id })
        .from(schema.branches)
        .where(eq(schema.branches.orgId, orgId));
      await tx
        .update(schema.devices)
        .set({ revokedAt: now })
        .where(and(inArray(schema.devices.branchId, branchIds), isNull(schema.devices.revokedAt)));
    }
    return row;
  });
  if (!org) return null;
  const owners = await db
    .select({ email: schema.user.email })
    .from(schema.memberships)
    .innerJoin(schema.user, eq(schema.user.id, schema.memberships.userId))
    .where(and(eq(schema.memberships.orgId, orgId), eq(schema.memberships.role, "owner")));
  const locale = reviewLocale(org.country);
  for (const owner of owners) {
    await mailer.sendReviewDecision({
      to: owner.email,
      locale,
      orgName: org.name,
      approved: decision === "approved",
      url: `${new URL(webUrl).origin}/owner`,
    });
  }
  return { org, emailed: owners.length };
}

/** Restaurants waiting for a decision, oldest first, with their owners' addresses. */
export async function listPending(db: Database) {
  const orgs = await db
    .select()
    .from(schema.organizations)
    .where(eq(schema.organizations.reviewStatus, "pending"))
    .orderBy(asc(schema.organizations.submittedAt));
  if (orgs.length === 0) return [];
  const owners = await db
    .select({ orgId: schema.memberships.orgId, email: schema.user.email })
    .from(schema.memberships)
    .innerJoin(schema.user, eq(schema.user.id, schema.memberships.userId))
    .where(
      and(
        eq(schema.memberships.role, "owner"),
        inArray(
          schema.memberships.orgId,
          orgs.map((o) => o.id),
        ),
      ),
    );
  return orgs.map((o) => ({
    ...o,
    owners: owners.filter((m) => m.orgId === o.id).map((m) => m.email),
  }));
}
