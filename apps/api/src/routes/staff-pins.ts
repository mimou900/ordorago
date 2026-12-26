// Staff PINs per branch (Task 17b, docs/design/staff-and-counter.html frame S7). Owners on
// every branch, managers on theirs: the same rule as setting up a tablet. The PIN itself is
// never returned or logged; the list only says who has one.
import { and, asc, desc, eq, gt, isNull, ne, or, schema, sql, type Database } from "@ordorago/db";
import { serviceDateFor } from "@ordorago/shared/service-date";
import type { FastifyInstance, FastifyRequest, onRequestHookHandler } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { stillThere } from "../delete-restaurant.ts";
import { ApiError, isUniqueViolation, notFound } from "../errors.ts";
import { callerOf } from "../session.ts";
import { PIN, type StaffPins } from "../staff-pins.ts";
import { manageableBranch } from "./devices.ts";

type StaffPinRow = typeof schema.staffPins.$inferSelect;

export const toStaffPinDto = (p: StaffPinRow) => ({
  id: p.id,
  branchId: p.branchId,
  displayName: p.displayName,
  createdAt: p.createdAt,
});

const branchParams = z.object({ branchId: z.uuid() });
const pinParams = z.object({ staffPinId: z.uuid() });
/** "Undo" after removing someone. */
const RESTORE_MS = 10 * 60_000;
/** In place of the hash once a new PIN replaced this one: no "Undo" can bring it back. */
const REPLACED = "replaced:";

const pinBody = z.strictObject({ pin: z.string().regex(PIN) });
const createBody = z.strictObject({
  displayName: z.string().trim().min(1).max(40),
  pin: z.string().regex(PIN),
});

export function staffPinRoutes(
  app: FastifyInstance,
  deps: {
    db: Database;
    signedIn: onRequestHookHandler;
    pins: StaffPins;
    /** New PINs one person may add per 10 minutes (default 10; tests raise it). */
    pinsPerWindow?: number;
  },
) {
  const { db, signedIn, pins } = deps;
  const r = app.withTypeProvider<ZodTypeProvider>();

  /** This PIN's row, once the caller is known to manage its branch. */
  async function manageable(request: FastifyRequest, staffPinId: string) {
    const [row] = await db
      .select()
      .from(schema.staffPins)
      .where(eq(schema.staffPins.id, staffPinId));
    if (!row) throw notFound("PIN not found.");
    const { orgId } = await manageableBranch(db, callerOf(request).memberships, row.branchId);
    return { ...row, orgId };
  }

  const taken = (error: unknown) =>
    isUniqueViolation(error)
      ? new ApiError(409, "pin_taken", "Someone here already uses this PIN.")
      : error;

  // "Already used" answers would let someone try every PIN to learn colleagues' ones:
  // 10 new PINs per person every 10 minutes is plenty for a team, and makes that slow
  // (about a week). Both ways of setting a PIN count together.
  const newPinLimit = {
    rateLimit: {
      groupId: "staff-pins",
      max: deps.pinsPerWindow ?? 10,
      timeWindow: "10 minutes",
      hook: "preHandler" as const,
      keyGenerator: (request: FastifyRequest) => request.caller?.userId ?? request.ip,
    },
  };

  /**
   * My team (docs/design/counter-and-team.html): owners and managers, who sign in with their
   * email; people with a PIN, in the order they joined; and the last cancellation.
   */
  r.get(
    "/v1/branches/:branchId/team",
    { onRequest: signedIn, schema: { params: branchParams } },
    async (request) => {
      const caller = callerOf(request);
      const branch = await manageableBranch(db, caller.memberships, request.params.branchId);
      // An email stands in for a missing name, but only owners see each other's
      const isOwner = caller.memberships.some(
        (m) => m.orgId === branch.orgId && m.role === "owner",
      );
      const { memberships, user, staffPins, orders, orderEvents } = schema;
      const [members, staff, [last]] = await Promise.all([
        db
          .select({ id: user.id, name: user.name, email: user.email, role: memberships.role })
          .from(memberships)
          .innerJoin(user, eq(user.id, memberships.userId))
          .where(
            and(
              eq(memberships.orgId, branch.orgId),
              or(
                eq(memberships.role, "owner"),
                and(
                  eq(memberships.role, "manager"),
                  sql`${branch.id} = any(${memberships.branchIds})`,
                ),
              ),
            ),
          )
          .orderBy(asc(user.email)),
        db
          .select()
          .from(staffPins)
          .where(and(eq(staffPins.branchId, branch.id), isNull(staffPins.removedAt)))
          .orderBy(asc(staffPins.createdAt)),
        db
          .select({
            number: orders.number,
            at: orderEvents.createdAt,
            name: sql<
              string | null
            >`coalesce(${staffPins.displayName}, nullif(${user.name}, ''), ${isOwner ? user.email : null})`,
          })
          .from(orders)
          .innerJoin(orderEvents, eq(orderEvents.orderId, orders.id))
          .leftJoin(staffPins, eq(staffPins.id, orderEvents.actorStaffPinId))
          .leftJoin(user, eq(user.id, orderEvents.actorUserId))
          .where(
            and(
              eq(orders.branchId, branch.id),
              eq(orders.serviceDate, serviceDateFor(branch.timezone, new Date())),
              eq(orders.status, "CANCELLED"),
              eq(orderEvents.type, "cancelled"),
            ),
          )
          .orderBy(desc(orderEvents.id))
          .limit(1),
      ]);
      const signingIn = (role: "owner" | "manager") =>
        members
          .filter((m) => m.role === role)
          .map((m) => ({
            id: m.id,
            name: m.name || (isOwner || role === "manager" ? m.email : null),
            role,
          }));
      return {
        people: [...signingIn("owner"), ...signingIn("manager")],
        staff: staff.map(toStaffPinDto),
        lastCancelled: last?.name ? last : null,
      };
    },
  );

  r.get(
    "/v1/branches/:branchId/staff-pins",
    { onRequest: signedIn, schema: { params: branchParams } },
    async (request) => {
      const branch = await manageableBranch(
        db,
        callerOf(request).memberships,
        request.params.branchId,
      );
      const rows = await db
        .select()
        .from(schema.staffPins)
        .where(and(eq(schema.staffPins.branchId, branch.id), isNull(schema.staffPins.removedAt)))
        .orderBy(asc(schema.staffPins.displayName));
      return rows.map(toStaffPinDto);
    },
  );

  r.post(
    "/v1/branches/:branchId/staff-pins",
    {
      onRequest: signedIn,
      schema: { params: branchParams, body: createBody },
      config: newPinLimit,
    },
    async (request, reply) => {
      const caller = callerOf(request);
      const branch = await manageableBranch(db, caller.memberships, request.params.branchId);
      try {
        const row = await db.transaction(async (tx) => {
          await stillThere(tx, branch.orgId);
          const [added] = (await tx
            .insert(schema.staffPins)
            .values({
              branchId: branch.id,
              displayName: request.body.displayName,
              pinHash: pins.hash(branch.id, request.body.pin),
              createdByUserId: caller.userId,
            })
            .returning()) as [StaffPinRow];
          return added;
        });
        return reply.status(201).send(toStaffPinDto(row));
      } catch (error) {
        throw taken(error);
      }
    },
  );

  /**
   * A new PIN for the same person: the old one stops at once. A new row, so the history can say
   * who set the PIN that cancelled an order; the old row keeps the name of past cancellations.
   */
  r.post(
    "/v1/staff-pins/:staffPinId/pin",
    { onRequest: signedIn, schema: { params: pinParams, body: pinBody }, config: newPinLimit },
    async (request) => {
      const found = await manageable(request, request.params.staffPinId);
      try {
        const row = await db.transaction(async (tx) => {
          await stillThere(tx, found.orgId);
          const [old] = await tx
            .update(schema.staffPins)
            .set({ removedAt: new Date(), pinHash: `${REPLACED}${found.id}` })
            .where(and(eq(schema.staffPins.id, found.id), isNull(schema.staffPins.removedAt)))
            .returning();
          if (!old) throw notFound("PIN not found.");
          const [fresh] = (await tx
            .insert(schema.staffPins)
            .values({
              branchId: old.branchId,
              displayName: old.displayName,
              pinHash: pins.hash(old.branchId, request.body.pin),
              createdByUserId: callerOf(request).userId,
            })
            .returning()) as [StaffPinRow];
          return fresh;
        });
        return toStaffPinDto(row);
      } catch (error) {
        throw taken(error);
      }
    },
  );

  /** "Undo" right after removing someone: their PIN works again, unless it was given away. */
  r.post(
    "/v1/staff-pins/:staffPinId/restore",
    { onRequest: signedIn, schema: { params: pinParams } },
    async (request) => {
      const found = await manageable(request, request.params.staffPinId);
      if (!found.removedAt) return toStaffPinDto(found);
      try {
        const [row] = await db
          .update(schema.staffPins)
          .set({ removedAt: null })
          .where(
            and(
              eq(schema.staffPins.id, found.id),
              gt(schema.staffPins.removedAt, new Date(Date.now() - RESTORE_MS)),
              ne(schema.staffPins.pinHash, `${REPLACED}${found.id}`),
            ),
          )
          .returning();
        if (!row) throw notFound("PIN not found.");
        return toStaffPinDto(row);
      } catch (error) {
        throw taken(error);
      }
    },
  );

  /** Removes a PIN. Past cancellations keep the name in the history. */
  r.post(
    "/v1/staff-pins/:staffPinId/remove",
    { onRequest: signedIn, schema: { params: pinParams } },
    async (request, reply) => {
      const row = await manageable(request, request.params.staffPinId);
      await db
        .update(schema.staffPins)
        .set({ removedAt: new Date() })
        .where(and(eq(schema.staffPins.id, row.id), isNull(schema.staffPins.removedAt)));
      return reply.status(204).send();
    },
  );
}
