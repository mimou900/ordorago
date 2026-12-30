// Deleting a restaurant for good (decision 82). The order history stays, because it is append-only
// (rule 2), but nothing in it or around it says whose it was: names, addresses, links, pictures,
// QR codes, tablets, staff names and the accounts of people who had only this restaurant go.
import {
  and,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  notExists,
  or,
  schema,
  sql,
  type Database,
} from "@ordorago/db";
import type { Billing } from "./billing.ts";
import { ApiError, notFound } from "./errors.ts";

/** What is left where a name has to be. */
const DELETED = "-";
/** Requests that were already on their way must not write anything back. */
export const isDeleted = (org: { name: string; reviewStatus: string; address: string | null }) =>
  org.name === DELETED && org.reviewStatus === "rejected" && org.address === null;

/** The same, for a change of the organization itself. */
export const notDeleted = or(
  ne(schema.organizations.name, DELETED),
  ne(schema.organizations.reviewStatus, "rejected"),
  isNotNull(schema.organizations.address),
);

/**
 * For anything that writes down who a restaurant is: inside the writing transaction, waits for a
 * delete that is running and refuses when it is done, so nothing is written back afterwards.
 */
export async function stillThere(tx: Pick<Database, "select">, orgId: string) {
  const { organizations } = schema;
  const [org] = await tx
    .select()
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .for("share");
  if (!org || isDeleted(org)) throw notFound("Organization not found.");
  return org;
}

const plain = (name: string) => name.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

export async function deleteRestaurant(options: {
  db: Database;
  billing: Pick<Billing, "close">;
  orgId: string;
  /** The restaurant's name as typed to confirm: the wrong one can't be deleted by a slip. */
  name: string;
  /** Our own addresses: an admin's account is never deleted with a restaurant. */
  admins: string[];
}): Promise<void> {
  const { db, billing, orgId, name, admins } = options;
  const { organizations, branches, orders, memberships, user } = schema;
  const read = async (from: Pick<Database, "select">) => {
    const [org] = await from.select().from(organizations).where(eq(organizations.id, orgId));
    // One that was deleted already has nobody left
    if (!org || isDeleted(org)) throw notFound("Organization not found.");
    if (plain(org.name) !== plain(name)) {
      throw new ApiError(409, "other_name", "That is not this restaurant's name.");
    }
    const [open] = await from
      .select({ id: orders.id })
      .from(orders)
      .innerJoin(branches, eq(branches.id, orders.branchId))
      .where(and(eq(branches.orgId, orgId), inArray(orders.status, ["WAITING", "READY"])))
      .limit(1);
    if (open) throw new ApiError(409, "open_orders", "Customers are waiting for their orders.");
    return org;
  };
  const { pausedAt } = await read(db);
  // No new orders from here on: one that came while Stripe answers would stop us halfway
  const ours = new Date();
  if (!pausedAt) {
    await db
      .update(organizations)
      .set({ pausedAt: ours })
      .where(and(eq(organizations.id, orgId), isNull(organizations.pausedAt)));
  }
  let customer: string | null;
  try {
    await read(db);
    // Stripe first: if it can't be told, nothing is deleted and the plan can still be found
    customer = await billing.close(orgId);
  } catch (error) {
    // Only our own pause: one an admin set, before or meanwhile, stays
    await db
      .update(organizations)
      .set({ pausedAt: null })
      .where(and(eq(organizations.id, orgId), eq(organizations.pausedAt, ours)));
    throw error;
  }
  // From here a refusal leaves it paused: its plan is over, and asking again finishes the job

  await db.transaction(async (tx) => {
    await tx
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .for("update");
    const org = await read(tx);
    // A card given in between, or right now, would be left behind
    const [busy] = await tx
      .select({ until: schema.billing.leaseUntil })
      .from(schema.billing)
      .where(eq(schema.billing.orgId, orgId))
      .for("update");
    if (org.stripeCustomerId !== customer || (busy?.until && busy.until > new Date())) {
      throw new ApiError(409, "try_again", "It changed meanwhile. Try again.");
    }
    const now = new Date();
    const mine = await tx
      .select({ id: branches.id, settings: branches.settings })
      .from(branches)
      .where(eq(branches.orgId, orgId));
    const ids = mine.map((b) => b.id);
    if (ids.length) {
      await tx.delete(schema.arrivals).where(inArray(schema.arrivals.branchId, ids));
      await tx.delete(schema.qrCodes).where(inArray(schema.qrCodes.branchId, ids));
      await tx
        .update(schema.devices)
        .set({ name: DELETED, revokedAt: sql`coalesce(${schema.devices.revokedAt}, now())` })
        .where(inArray(schema.devices.branchId, ids));
      await tx
        .update(schema.staffPins)
        .set({
          displayName: DELETED,
          removedAt: sql`coalesce(${schema.staffPins.removedAt}, now())`,
        })
        .where(inArray(schema.staffPins.branchId, ids));
    }
    for (const { id, settings } of mine) {
      await tx
        .update(branches)
        .set({
          name: DELETED,
          slug: `deleted-${id}`,
          pickupText: DELETED,
          logoUrl: null,
          reviewUrl: null,
          instagramUrl: null,
          facebookUrl: null,
          tiktokUrl: null,
          websiteUrl: null,
          settings: { ...settings, place: null },
          updatedAt: now,
        })
        .where(eq(branches.id, id));
    }
    await tx.delete(schema.logos).where(eq(schema.logos.orgId, orgId));
    await tx.delete(schema.invitations).where(eq(schema.invitations.orgId, orgId));
    await tx.delete(schema.billing).where(eq(schema.billing.orgId, orgId));
    // Their accounts first, as opening another restaurant does: that one is then seen below
    const members = tx
      .select({ id: memberships.userId })
      .from(memberships)
      .where(eq(memberships.orgId, orgId));
    await tx
      .select({ id: user.id })
      .from(user)
      .where(inArray(user.id, members))
      .orderBy(user.id)
      .for("update");
    const people = await tx
      .delete(memberships)
      .where(eq(memberships.orgId, orgId))
      .returning({ userId: memberships.userId });
    if (people.length) {
      const elsewhere = tx
        .select({ one: sql`1` })
        .from(memberships)
        .where(and(eq(memberships.userId, user.id), ne(memberships.orgId, orgId)));
      const accounts = await tx
        .select({ id: user.id, email: user.email })
        .from(user)
        .where(
          and(
            inArray(
              user.id,
              people.map((p) => p.userId),
            ),
            notExists(elsewhere),
          ),
        );
      const gone = accounts.filter((a) => !admins.includes(a.email.toLowerCase()));
      if (gone.length) {
        await tx.delete(user).where(
          inArray(
            user.id,
            gone.map((a) => a.id),
          ),
        );
      }
    }
    await tx
      .update(organizations)
      .set({
        name: DELETED,
        // Rejected: no page, tablet or list of ours shows it any more
        reviewStatus: "rejected",
        plan: "free",
        trialEndsAt: null,
        earlierOrgId: null,
        newOwnerAt: null,
        stripeCustomerId: null,
        address: null,
        websiteUrl: null,
        phone: null,
        companyNumber: null,
        foodKind: null,
        moreFoods: [],
        dish: null,
        tint: null,
        fixAsked: [],
        updatedAt: now,
      })
      .where(eq(organizations.id, orgId));
  });
}
