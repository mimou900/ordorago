// Restaurant review (decision 49): a new restaurant waits as "pending" until ORDORAGO has
// checked it is real. Until then nothing opens: no dashboard, QR code, tablet, team or order
// (decision 88). Its owner can only wait, or correct what they sent us.
import {
  and,
  asc,
  ensureCounterCode,
  eq,
  inArray,
  isNotNull,
  isNull,
  schema,
  sql,
  type Database,
} from "@ordorago/db";
import { localeOfCountry } from "@ordorago/shared/locales";
import { companyDigits, sameRestaurant, trialEnd } from "@ordorago/shared/plan";
import { ApiError } from "./errors.ts";
import { EMAIL_LOCALES, type EmailLocale, type Mailer } from "./mailer.ts";

export type ReviewStatus = (typeof schema.reviewStatus.enumValues)[number];

export const restaurantPending = () =>
  new ApiError(
    403,
    "restaurant_pending",
    "We're still checking this restaurant. Everything opens once it's approved.",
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

/** Refuses a new order at a restaurant we paused (decision 65). Open orders can be finished. */
export async function requireOpenBranch(db: Database, branchId: string) {
  if (await isPaused(db, branchId)) {
    throw paused();
  }
}

/**
 * A paused restaurant opens no order for this number, by staff or by customer. One that is
 * open already goes on: it is found, not opened.
 */
export async function requireMayOpen(
  db: Database,
  branchId: string,
  number: string,
  serviceDate: string,
) {
  if (!(await isPaused(db, branchId))) return;
  const [open] = await db
    .select({ id: schema.orders.id })
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.branchId, branchId),
        eq(schema.orders.number, number),
        eq(schema.orders.serviceDate, serviceDate),
        inArray(schema.orders.status, ["WAITING", "READY"]),
      ),
    );
  if (!open) throw paused();
}

export const paused = () =>
  new ApiError(403, "restaurant_paused", "This restaurant is paused. Write to ORDORAGO.");

export async function isPaused(db: Database, branchId: string): Promise<boolean> {
  const [row] = await db
    .select({ pausedAt: schema.organizations.pausedAt })
    .from(schema.branches)
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.branches.orgId))
    .where(eq(schema.branches.id, branchId));
  return row?.pausedAt != null;
}

/** Refuses anything that needs a checked restaurant at an unchecked one. */
export async function requireApprovedOrganization(db: Database, orgId: string) {
  const [org] = await db
    .select({ status: schema.organizations.reviewStatus })
    .from(schema.organizations)
    .where(eq(schema.organizations.id, orgId));
  if (org?.status !== "approved") throw restaurantPending();
}

export async function isRefused(db: Database, orgId: string): Promise<boolean> {
  const [org] = await db
    .select({ status: schema.organizations.reviewStatus })
    .from(schema.organizations)
    .where(eq(schema.organizations.id, orgId));
  return org?.status === "rejected";
}

/** Refuses anything that needs a checked restaurant at a location of an unchecked one. */
export async function requireApprovedBranch(db: Database, branchId: string) {
  if ((await reviewStatusOfBranch(db, branchId)) !== "approved") throw restaurantPending();
}

/** The first account of the same restaurant that had its free days (decision 64), if any. */
export async function earlierRestaurant(
  tx: Pick<Database, "select">,
  org: { id?: string; country: string; companyNumber: string | null; address: string | null },
): Promise<string | null> {
  const { organizations: o } = schema;
  const earlier = await tx
    .select({ id: o.id, country: o.country, companyNumber: o.companyNumber, address: o.address })
    .from(o)
    .where(and(eq(o.country, org.country), isNotNull(o.trialEndsAt)))
    .orderBy(asc(o.createdAt));
  return earlier.find((e) => e.id !== org.id && sameRestaurant(e, org))?.id ?? null;
}

export const alreadyDecided = () =>
  new ApiError(409, "already_started", "This is decided already.");

/** The language of the review emails: the restaurant's country, else English. */
export const reviewLocale = (country: string): EmailLocale =>
  EMAIL_LOCALES.find((l) => l === localeOfCountry(country)) ?? "en";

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
  /** We checked that a returning restaurant has a new owner: new free days (decision 64). */
  newOwner?: boolean;
  /** Refuses one that was decided already, so two people can't both decide (409). */
  onlyPending?: boolean;
  /**
   * When the details we looked at were sent: corrected since, they must be looked at again. An
   * owner can correct them at any moment (decision 88), so every caller says what it looked at;
   * undefined only where nobody looked, as for a refusal.
   */
  seenAt: string | null | undefined;
  /** An email that did not leave: the decision stands. Without this, the error is thrown. */
  emailFailed?: (error: unknown) => void;
  /** Starts the free days at Stripe, or ends everything there after a refusal (decision 71). */
  settle?: (orgId: string) => Promise<void>;
}) {
  const { db, mailer, webUrl, orgId, decision, newOwner, onlyPending, seenAt, emailFailed } =
    options;
  const now = new Date();
  const org = await db.transaction(async (tx) => {
    // One decision at a time: two accounts of one restaurant can't both be the first
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('review'))`);
    const [before] = await tx
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.id, orgId))
      .for("update");
    if (onlyPending && before && before.reviewStatus !== "pending") throw alreadyDecided();
    if (seenAt !== undefined && (before?.submittedAt?.toISOString() ?? null) !== seenAt) {
      throw new ApiError(409, "details_changed", "The details changed. Look at them again.");
    }
    // The free days start now, so nobody loses any while waiting (decision 65). A restaurant
    // that had them already goes on Free, unless we found it has a new owner: the owner's word
    // alone gives nothing. Decided once: approving again never gives new days
    const starts = before?.plan === "new" && decision === "approved";
    // Looked up again: two accounts of one restaurant may have waited at the same time
    const earlierOrgId =
      before && starts ? (before.earlierOrgId ?? (await earlierRestaurant(tx, before))) : null;
    const start =
      earlierOrgId && !newOwner
        ? { plan: "free" as const, earlierOrgId }
        : { plan: "trial" as const, trialEndsAt: trialEnd(now) };
    const [row] = await tx
      .update(schema.organizations)
      .set({
        reviewStatus: decision,
        reviewedAt: now,
        fixAsked: [],
        updatedAt: now,
        ...(starts ? start : {}),
      })
      .where(eq(schema.organizations.id, orgId))
      .returning();
    // Its QR codes are made now, not before (decision 79)
    if (row && decision === "approved") {
      const branches = await tx
        .select({ id: schema.branches.id })
        .from(schema.branches)
        .where(eq(schema.branches.orgId, orgId));
      for (const { id } of branches) await ensureCounterCode(tx, id);
    }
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
  let settled = true;
  try {
    await options.settle?.(orgId);
  } catch {
    // The decision stands. It is finished at the owner's next visit, at Stripe's next event
    // (three days before any first payment at the latest), or by running this again
    settled = false;
  }
  const owners = await db
    .select({ email: schema.user.email })
    .from(schema.memberships)
    .innerJoin(schema.user, eq(schema.user.id, schema.memberships.userId))
    .where(and(eq(schema.memberships.orgId, orgId), eq(schema.memberships.role, "owner")));
  const locale = reviewLocale(org.country);
  let emailed = 0;
  for (const owner of owners) {
    try {
      await mailer.sendReviewDecision({
        to: owner.email,
        locale,
        orgName: org.name,
        approved: decision === "approved",
        // Only when they really start now: not for a restaurant that had them, nor twice
        freeDays: org.trialEndsAt?.getTime() === trialEnd(now).getTime(),
        url: `${new URL(webUrl).origin}/owner`,
      });
      emailed += 1;
    } catch (error) {
      if (!emailFailed) throw error;
      emailFailed(error);
    }
  }
  return { org, emailed, owners: owners.length, settled };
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
  const tried = await db
    .select({ id: schema.organizations.id, companyNumber: schema.organizations.companyNumber })
    .from(schema.organizations)
    .where(isNotNull(schema.organizations.trialEndsAt));
  const waiting = [];
  for (const o of orgs) {
    // Looked up now: the earlier account may have been approved after this one signed up
    const earlierOrgId = o.earlierOrgId ?? (await earlierRestaurant(db, o));
    const digits = companyDigits(o.companyNumber);
    const similar =
      earlierOrgId || digits.length < 5
        ? undefined
        : tried.find((e) => e.id !== o.id && companyDigits(e.companyNumber) === digits);
    waiting.push({ ...o, earlierOrgId, similarOrgId: similar?.id ?? null });
  }
  return waiting.map((o) => ({
    ...o,
    owners: owners.filter((m) => m.orgId === o.id).map((m) => m.email),
  }));
}
