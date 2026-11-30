// Shared devices (Task 17, docs/design/staff-and-counter.html frame S5). An owner or manager
// sets a tablet up once; the tablet then acts on one branch with its own key, so staff need
// no accounts. Only a hash of the key is stored, and a device can be revoked at any time.
import { and, desc, eq, isNull, schema, type Database } from "@ordorago/db";
import type { FastifyInstance, onRequestHookHandler } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { canEditBranch, canSeeBranch, type Membership } from "../authz.ts";
import { ApiError, forbidden, notFound } from "../errors.ts";
import { callerOf, hashDeviceKey, newDeviceKey } from "../session.ts";
import { toBranchDto } from "./branches.ts";

type DeviceRow = typeof schema.devices.$inferSelect;

/** What Settings shows about a device. Never the key or its hash. */
export const toDeviceDto = (d: DeviceRow) => ({
  id: d.id,
  branchId: d.branchId,
  name: d.name,
  mode: d.mode,
  createdAt: d.createdAt,
  lastSeenAt: d.lastSeenAt,
});

const createBody = z.strictObject({
  branchId: z.uuid(),
  name: z.string().trim().min(1).max(60),
  mode: z.enum(["queue", "counter"]),
});
const branchParams = z.object({ branchId: z.uuid() });
const deviceParams = z.object({ deviceId: z.uuid() });

/**
 * The branch, if the signed-in caller may manage its devices and staff PINs: an owner, or
 * the branch's manager. 404 if they can't see it at all, 403 if they only work there.
 */
export async function manageableBranch(db: Database, memberships: Membership[], branchId: string) {
  const [branch] = await db.select().from(schema.branches).where(eq(schema.branches.id, branchId));
  if (!branch || !canSeeBranch(memberships, branch)) throw notFound("Branch not found.");
  if (!canEditBranch(memberships, branch)) throw forbidden();
  return branch;
}

export function deviceRoutes(
  app: FastifyInstance,
  deps: { db: Database; signedIn: onRequestHookHandler; device: onRequestHookHandler },
) {
  const { db, signedIn, device } = deps;
  const r = app.withTypeProvider<ZodTypeProvider>();

  const manageable = (memberships: Membership[], branchId: string) =>
    manageableBranch(db, memberships, branchId);

  /** Sets this device up. The key is in this response only; the device keeps it. */
  r.post(
    "/v1/devices",
    { onRequest: signedIn, schema: { body: createBody } },
    async (request, reply) => {
      const caller = callerOf(request);
      const branch = await manageable(caller.memberships, request.body.branchId);
      const key = newDeviceKey();
      const [row] = (await db
        .insert(schema.devices)
        .values({
          branchId: branch.id,
          name: request.body.name,
          mode: request.body.mode,
          keyHash: hashDeviceKey(key),
          createdByUserId: caller.userId,
        })
        .returning()) as [DeviceRow];
      return reply.status(201).send({ device: toDeviceDto(row), key });
    },
  );

  /** The device asking about itself: its name, mode and branch (the tablet's start screen). */
  r.get("/v1/device", { onRequest: device }, async (request) => {
    const deviceId = request.device?.deviceId;
    if (!deviceId) throw new ApiError(401, "unauthorized", "Set up this device to continue.");
    const [row] = await db
      .select({ device: schema.devices, branch: schema.branches })
      .from(schema.devices)
      .innerJoin(schema.branches, eq(schema.branches.id, schema.devices.branchId))
      .where(eq(schema.devices.id, deviceId));
    if (!row) throw new ApiError(401, "unauthorized", "Set up this device to continue.");
    return { device: toDeviceDto(row.device), branch: toBranchDto(row.branch) };
  });

  /** Devices still signed in at a branch, newest first. */
  r.get(
    "/v1/branches/:branchId/devices",
    { onRequest: signedIn, schema: { params: branchParams } },
    async (request) => {
      const branch = await manageable(callerOf(request).memberships, request.params.branchId);
      const rows = await db
        .select()
        .from(schema.devices)
        .where(and(eq(schema.devices.branchId, branch.id), isNull(schema.devices.revokedAt)))
        .orderBy(desc(schema.devices.createdAt));
      return rows.map(toDeviceDto);
    },
  );

  /** Signs a device out for good: its key stops working on the next request. */
  r.post(
    "/v1/devices/:deviceId/revoke",
    { onRequest: signedIn, schema: { params: deviceParams } },
    async (request, reply) => {
      const caller = callerOf(request);
      const [row] = await db
        .select()
        .from(schema.devices)
        .where(eq(schema.devices.id, request.params.deviceId));
      if (!row) throw notFound("Device not found.");
      await manageable(caller.memberships, row.branchId);
      await db
        .update(schema.devices)
        .set({ revokedAt: new Date() })
        .where(and(eq(schema.devices.id, row.id), isNull(schema.devices.revokedAt)));
      return reply.status(204).send();
    },
  );
}
