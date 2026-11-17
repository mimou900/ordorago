// Staff PINs per branch (Task 17b, docs/design/staff-and-counter.html frame S7). Owners on
// every branch, managers on theirs: the same rule as setting up a tablet. The PIN itself is
// never returned or logged; the list only says who has one.
import { and, asc, eq, isNull, schema, type Database } from "@ordorago/db";
import type { FastifyInstance, onRequestHookHandler } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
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
const createBody = z.strictObject({
  displayName: z.string().trim().min(1).max(40),
  pin: z.string().regex(PIN),
});

export function staffPinRoutes(
  app: FastifyInstance,
  deps: { db: Database; signedIn: onRequestHookHandler; pins: StaffPins },
) {
  const { db, signedIn, pins } = deps;
  const r = app.withTypeProvider<ZodTypeProvider>();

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
    { onRequest: signedIn, schema: { params: branchParams, body: createBody } },
    async (request, reply) => {
      const caller = callerOf(request);
      const branch = await manageableBranch(db, caller.memberships, request.params.branchId);
      try {
        const [row] = (await db
          .insert(schema.staffPins)
          .values({
            branchId: branch.id,
            displayName: request.body.displayName,
            pinHash: pins.hash(branch.id, request.body.pin),
            createdByUserId: caller.userId,
          })
          .returning()) as [StaffPinRow];
        return reply.status(201).send(toStaffPinDto(row));
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ApiError(409, "pin_taken", "Someone here already uses this PIN.");
        }
        throw error;
      }
    },
  );

  /** Removes a PIN for good. Past cancellations keep the name in the history. */
  r.post(
    "/v1/staff-pins/:staffPinId/remove",
    { onRequest: signedIn, schema: { params: pinParams } },
    async (request, reply) => {
      const [row] = await db
        .select()
        .from(schema.staffPins)
        .where(eq(schema.staffPins.id, request.params.staffPinId));
      if (!row) throw notFound("PIN not found.");
      await manageableBranch(db, callerOf(request).memberships, row.branchId);
      await db
        .update(schema.staffPins)
        .set({ removedAt: new Date() })
        .where(and(eq(schema.staffPins.id, row.id), isNull(schema.staffPins.removedAt)));
      return reply.status(204).send();
    },
  );
}
