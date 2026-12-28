// Shared devices (Task 17, docs/design/staff-and-counter.html frame S5). An owner or manager
// sets a tablet up once; the tablet then acts on one branch with its own key, so staff need
// no accounts. Only a hash of the key is stored, and a device can be revoked at any time.
import {
  and,
  asc,
  desc,
  ensureCounterCode,
  eq,
  gt,
  inArray,
  isNull,
  or,
  schema,
  type Database,
} from "@ordorago/db";
import type { FastifyInstance, onRequestHookHandler } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { canEditBranch, canSeeBranch, type Membership } from "../authz.ts";
import { stillThere } from "../delete-restaurant.ts";
import { ApiError, forbidden, notFound } from "../errors.ts";
import { logoUrlOfBranch } from "../logo.ts";
import {
  requireApprovedBranch,
  requireApprovedOrganization,
  restaurantPending,
} from "../review.ts";
import { callerOf, hashDeviceKey, newDeviceKey } from "../session.ts";
import type { LiveSignal } from "../live/hub.ts";
import type { Live } from "../live/index.ts";
import type { OrderQr } from "../order-qr.ts";
import { toBranchDto } from "./branches.ts";
import { toLookDto } from "./organizations.ts";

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
  mode: z.enum(["queue", "counter", "order_qr"]),
});
const branchParams = z.object({ branchId: z.uuid() });
const deviceParams = z.object({ deviceId: z.uuid() });

/**
 * The branch, if the signed-in caller may manage its devices and staff PINs: an owner, or
 * the branch's manager. 404 if they can't see it at all, 403 if they only work there, or
 * while ORDORAGO has not approved the restaurant.
 */
export async function manageableBranch(db: Database, memberships: Membership[], branchId: string) {
  const [branch] = await db.select().from(schema.branches).where(eq(schema.branches.id, branchId));
  if (!branch || !canSeeBranch(memberships, branch)) throw notFound("Branch not found.");
  if (!canEditBranch(memberships, branch)) throw forbidden();
  await requireApprovedOrganization(db, branch.orgId);
  return branch;
}

/**
 * A number still waiting after this long leaves the counter screen (staff keep seeing it):
 * numbers can be opened without signing in, so made-up ones must not hold places on the TV.
 */
export const PREPARING_SHOWN_MS = 2 * 60 * 60_000;

export function deviceRoutes(
  app: FastifyInstance,
  deps: {
    db: Database;
    signedIn: onRequestHookHandler;
    device: onRequestHookHandler;
    live: Live;
    orderQr: OrderQr;
    /** How often an open counter stream checks the device was not revoked. */
    revokeCheckMs?: number;
  },
) {
  const { db, signedIn, device, live, orderQr } = deps;
  const revokeCheckMs = deps.revokeCheckMs ?? 30_000;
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
      const row = await db.transaction(async (tx) => {
        // Asked again under the lock: a refusal meanwhile has revoked the tablets there were
        const org = await stillThere(tx, branch.orgId);
        if (org.reviewStatus !== "approved") throw restaurantPending();
        const [added] = (await tx
          .insert(schema.devices)
          .values({
            branchId: branch.id,
            name: request.body.name,
            mode: request.body.mode,
            keyHash: hashDeviceKey(key),
            createdByUserId: caller.userId,
          })
          .returning()) as [DeviceRow];
        return added;
      });
      // Staff tablets get their "Show QR code" button at once
      if (row.mode === "order_qr") await live.publishOrderQr(branch.id);
      return reply.status(201).send({ device: toDeviceDto(row), key });
    },
  );

  /** The device asking about itself: its name, mode and branch (the tablet's start screen). */
  r.get("/v1/device", { onRequest: device }, async (request) => {
    const deviceId = request.device?.deviceId;
    if (!deviceId) throw new ApiError(401, "unauthorized", "Set up this device to continue.");
    const [row] = await db
      .select({
        device: schema.devices,
        branch: schema.branches,
        logoUrl: logoUrlOfBranch,
        org: {
          name: schema.organizations.name,
          foodKind: schema.organizations.foodKind,
          moreFoods: schema.organizations.moreFoods,
          dish: schema.organizations.dish,
          tint: schema.organizations.tint,
        },
      })
      .from(schema.devices)
      .innerJoin(schema.branches, eq(schema.branches.id, schema.devices.branchId))
      .innerJoin(schema.organizations, eq(schema.organizations.id, schema.branches.orgId))
      .where(eq(schema.devices.id, deviceId));
    if (!row) throw new ApiError(401, "unauthorized", "Set up this device to continue.");
    return {
      device: toDeviceDto(row.device),
      branch: { ...toBranchDto(row.branch), logoUrl: row.logoUrl },
      // The name and picture customers know the place by
      restaurant: { name: row.org.name, look: toLookDto(row.org) },
      // The counter screen shows the stand's QR code (/r/<code>)
      counterCode: await ensureCounterCode(db, row.branch.id),
    };
  });

  /**
   * The counter screen's live lists (docs/design/counter-and-team.html): the numbers that are
   * READY, oldest first by READY time, and the numbers still being prepared, oldest order
   * first. A pending READY is still WAITING, so it stays with the ones being prepared
   * (rule 12). No order ids, times or tokens leave the API. Sent again whenever they change;
   * a screen from before "preparing" existed reads only "numbers".
   */
  r.get("/v1/device/counter", { onRequest: device }, async (request, reply) => {
    const caller = request.device;
    if (!caller) throw new ApiError(401, "unauthorized", "Set up this device to continue.");
    if (caller.mode !== "counter") {
      throw new ApiError(403, "forbidden", "This device is not a counter screen.");
    }
    const lists = async () => {
      const open = await db
        .select({ number: schema.orders.number, status: schema.orders.status })
        .from(schema.orders)
        .where(
          and(
            eq(schema.orders.branchId, caller.branchId),
            inArray(schema.orders.status, ["READY", "WAITING"]),
            or(
              eq(schema.orders.status, "READY"),
              gt(schema.orders.createdAt, new Date(Date.now() - PREPARING_SHOWN_MS)),
            ),
          ),
        )
        .orderBy(
          asc(schema.orders.readyAt),
          asc(schema.orders.createdAt),
          asc(schema.orders.number),
        );
      const numbers = (status: "READY" | "WAITING") =>
        open.filter((o) => o.status === status).map((o) => o.number);
      return { numbers: numbers("READY"), preparing: numbers("WAITING") };
    };

    const stream = live.openStream(reply);
    let last = "";
    const send = async () => {
      const now = await lists();
      const text = JSON.stringify(now);
      if (stream.closed || text === last) return;
      last = text;
      stream.send("numbers", now);
    };
    const onSignal = async (_signal: LiveSignal) => {
      if (!stream.closed) await send();
    };

    let stop: (() => Promise<void>) | undefined;
    stream.onClose(() => void stop?.());
    // A revoked screen loses its stream within revokeCheckMs, as the order queue does
    const check = setInterval(() => {
      void db
        .select({ revokedAt: schema.devices.revokedAt })
        .from(schema.devices)
        .where(eq(schema.devices.id, caller.deviceId))
        .then(
          ([row]) => {
            if (!row || row.revokedAt) stream.close();
          },
          () => undefined,
        );
    }, revokeCheckMs);
    stream.onClose(() => clearInterval(check));
    try {
      const stopWatching = await live.hub.watch(caller.branchId, onSignal);
      if (stream.closed) await stopWatching();
      else stop = stopWatching;
      await live.hub.run(caller.branchId, send);
    } catch (error) {
      request.log.error({ err: error }, "could not start a counter stream");
      stream.close();
    }
    return reply;
  });

  /**
   * The order QR screen's live state (docs/design/order-qr-screen.html): the number on offer
   * with the ticket its QR code carries, and the last scan for a few seconds. Automatic mode
   * always has a number on offer while the screen is open.
   */
  r.get("/v1/device/order-qr", { onRequest: device }, async (request, reply) => {
    const caller = request.device;
    if (!caller) throw new ApiError(401, "unauthorized", "Set up this device to continue.");
    if (caller.mode !== "order_qr") {
      throw new ApiError(403, "forbidden", "This device is not an order QR screen.");
    }
    // Decision 49: no codes for a restaurant that isn't approved
    await requireApprovedBranch(db, caller.branchId);
    const loadBranch = async () =>
      (await db.select().from(schema.branches).where(eq(schema.branches.id, caller.branchId)))[0];

    const stream = live.openStream(reply);
    let last = "";
    const send = async () => {
      if (stream.closed) return;
      const branch = await loadBranch();
      if (!branch) return stream.close();
      await orderQr.refresh(branch);
      const state = await orderQr.screenView(branch);
      const text = JSON.stringify(state);
      if (stream.closed || text === last) return;
      last = text;
      stream.send("state", state);
    };

    let stop: (() => Promise<void>) | undefined;
    stream.onClose(() => void stop?.());
    // Also how an old code leaves the screen: nothing else happens when time runs out
    const check = setInterval(() => {
      void db
        .select({ revokedAt: schema.devices.revokedAt })
        .from(schema.devices)
        .where(eq(schema.devices.id, caller.deviceId))
        .then(
          ([row]) => {
            if (!row || row.revokedAt) stream.close();
            else void live.hub.run(caller.branchId, send);
          },
          () => undefined,
        );
    }, revokeCheckMs);
    stream.onClose(() => clearInterval(check));
    try {
      const stopWatching = await live.hub.watch(caller.branchId, send);
      if (stream.closed) await stopWatching();
      else stop = stopWatching;
      await live.hub.run(caller.branchId, send);
    } catch (error) {
      request.log.error({ err: error }, "could not start an order QR stream");
      stream.close();
    }
    return reply;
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
      if (row.mode === "order_qr") {
        const [branch] = await db
          .select()
          .from(schema.branches)
          .where(eq(schema.branches.id, row.branchId));
        // With no screen left, no code is on offer
        if (branch && !(await orderQr.hasScreen(branch.id))) await orderQr.hide(branch);
        await live.publishOrderQr(row.branchId);
      }
      return reply.status(204).send();
    },
  );
}
