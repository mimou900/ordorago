// Deleting a restaurant for good (decision 82). The order history stays, because it is append-only
// (rule 2), but nothing in it or around it says whose it was: names, addresses, links, pictures,
// QR codes, tablets, staff names and the accounts of people who had only this restaurant go.
import { and, eq, inArray, ne, notExists, schema, sql, type Database } from "@ordorago/db";
import type { Billing } from "./billing.ts";
import { ApiError, notFound } from "./errors.ts";

/** What is left where a name has to be. */
const DELETED = "-";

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
    if (!org || org.name === DELETED) throw notFound("Organization not found.");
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
  await read(db);
  // Stripe first: if it can't be told, nothing is deleted and the plan can still be found
  const customer = await billing.close(orgId);

  await db.transaction(async (tx) => {
    await tx
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .for("update");
    const org = await read(tx);
    // A card given in between would be left behind
    if (org.stripeCustomerId !== customer) {
      throw new ApiError(409, "try_again", "It changed meanwhile. Try again.");
    }
    const now = new Date();
    const mine = await tx
      .select({ id: branches.id, settings: branches.settings })
      .from(branches)
      .where(eq(branches.orgId, orgId));
    const ids = mine.map((b) => b.id);
    if (ids.length) {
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
