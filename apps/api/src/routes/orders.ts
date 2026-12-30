// Staff order endpoints (Blueprint §7). Every change goes through applyOrderTransition (one
// transaction with its event and outbox row). Access is checked by branch, from the order's
// own row: an order in a branch the caller cannot see answers 404, as if it did not exist.
import {
  and,
  applyOrderTransition,
  desc,
  eq,
  inArray,
  insertOrder,
  isNull,
  schema,
  sql,
  type Database,
} from "@ordorago/db";
import { parseOrderNumber } from "@ordorago/shared/number-format";
import {
  CANCEL_REASONS,
  cancel,
  collect,
  notCollected,
  recall,
  requestReady,
  undoCollect,
  undoReady,
  type Actor,
  type OrderState,
  type TransitionError,
  type TransitionResult,
} from "@ordorago/shared/orders";
import { branchSettingsSchema, type OrderQrMode } from "@ordorago/shared/schemas";
import { serviceDateFor } from "@ordorago/shared/service-date";
import { scheduleReadyCommit } from "@ordorago/worker/queue";
import type {
  FastifyBaseLogger,
  FastifyInstance,
  FastifyRequest,
  onRequestHookHandler,
} from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { canSeeBranch } from "../authz.ts";
import { scansFirst, type Arrivals } from "../arrivals.ts";
import { ApiError, notFound } from "../errors.ts";
import { requireApprovedBranch, requireMayOpen, requireOpenBranch } from "../review.ts";
import type { LiveSignal } from "../live/hub.ts";
import type { Live } from "../live/index.ts";
import type { OrderQr } from "../order-qr.ts";
import { callerOf } from "../session.ts";
import { PIN, type StaffPins } from "../staff-pins.ts";

type OrderRow = typeof schema.orders.$inferSelect;

/** Whether a phone follows the order (decision 63). */
const scanOf = (o: OrderRow) =>
  o.confirmedAt || o.source === "customer"
    ? "confirmed"
    : o.scannedAt
      ? "scanned"
      : o.skippedAt
        ? "skipped"
        : "waiting";

/**
 * What staff screens get. Never the public token: it is the customer's only credential,
 * and staff have no use for it.
 */
const toStaffOrderDto = (o: OrderRow, silent: boolean) => ({
  id: o.id,
  number: o.number,
  serviceDate: o.serviceDate,
  source: o.source,
  status: o.status,
  createdAt: o.createdAt,
  readyPendingUntil: o.readyPendingUntil,
  readyAt: o.readyAt,
  acknowledgedAt: o.acknowledgedAt,
  collectedAt: o.collectedAt,
  // "On the way" = READY with acknowledged_at set (CLAUDE.md rule 1)
  onTheWay: o.status === "READY" && o.acknowledgedAt !== null,
  closedAt: o.closedAt,
  recalled: o.recalledAt !== null,
  scan: scanOf(o),
  /** Its phone was accepted, but nobody touched it: browsers keep it quiet, so call out. */
  ...(silent ? { silent } : {}),
});

const branchParams = z.object({ branchId: z.uuid() });
const orderParams = z.object({ orderId: z.uuid() });
const arrivalParams = z.object({ branchId: z.uuid(), arrivalId: z.uuid() });
/** The receipt's number, where the till prints one; the phone shows it from then on. */
const acceptBody = z.strictObject({ number: z.string().max(64).optional() }).nullish();
const createBody = z.strictObject({
  number: z.string().max(64),
  /** Staff typed a number nobody connected to and pressed READY: same 3-second window. */
  ready: z.boolean().optional(),
  /** "Skip 34, add 35": orders this screen added that nobody scanned. */
  skip: z.array(z.uuid()).max(20).optional(),
});
/** The number to show, or the one on screen that nobody scanned. */
const orderQrBody = z.strictObject({ number: z.string().max(64) });
const cancelBody = z.strictObject({
  /** A shared device's staff PIN (Task 17b); a signed-in person needs none. */
  pin: z.string().regex(PIN).optional(),
  /** The tablet's confirmation dialog was answered "Cancel order" (CLAUDE.md rule 12). */
  confirmed: z.literal(true),
  reason: z.enum(CANCEL_REASONS),
});

/**
 * Whoever is acting on a staff route: a shared device (one branch) or a signed-in person
 * (their memberships). Both are staff to the state machine.
 */
interface StaffCaller {
  actor: Actor;
  canSee(branch: { id: string; orgId: string }): boolean;
}

function staffOf(request: FastifyRequest): StaffCaller {
  const device = request.device;
  if (device) {
    return {
      actor: { kind: "staff", deviceId: device.deviceId },
      canSee: (branch) => branch.id === device.branchId,
    };
  }
  const caller = callerOf(request);
  return {
    actor: { kind: "staff", userId: caller.userId },
    canSee: (branch) => canSeeBranch(caller.memberships, branch),
  };
}

const REVOKE_CHECK_MS = 30_000;

/** A refusal from the state machine, as the API's 409. */
function refused(error: TransitionError): ApiError {
  const { code, pendingUntil } = error;
  return new ApiError(409, code, `This order cannot do that now (${code}).`, {
    ...(pendingUntil ? { readyPendingUntil: pendingUntil.toISOString() } : {}),
  });
}

export function orderRoutes(
  app: FastifyInstance,
  /** `staff`: a shared queue device or a signed-in person (requireStaff). */
  deps: {
    db: Database;
    staff: onRequestHookHandler;
    live: Live;
    pins: StaffPins;
    orderQr: OrderQr;
    arrivals: Arrivals;
    /** How often an open device stream checks the device was not revoked. */
    revokeCheckMs?: number;
  },
) {
  const { db, staff, live, pins, orderQr, arrivals } = deps;
  const revokeCheckMs = deps.revokeCheckMs ?? REVOKE_CHECK_MS;
  const r = app.withTypeProvider<ZodTypeProvider>();

  /** The orders as staff screens get them, with whether each phone can ring. */
  async function forStaff(rows: OrderRow[]) {
    const open = rows.filter(
      (o) => o.confirmedAt && (o.status === "WAITING" || o.status === "READY"),
    );
    const silent = await arrivals.silent(open.map((o) => o.id));
    return rows.map((o) => toStaffOrderDto(o, silent.has(o.id)));
  }
  const one = async (row: OrderRow) => (await forStaff([row]))[0];

  async function visibleBranch(caller: StaffCaller, branchId: string) {
    const [branch] = await db
      .select()
      .from(schema.branches)
      .where(eq(schema.branches.id, branchId));
    if (!branch || !caller.canSee(branch)) throw notFound("Branch not found.");
    // Decision 49: every staff route (queue, stream, keypad) needs an approved restaurant,
    // for tablets and for people signed in with their own account alike
    await requireApprovedBranch(db, branch.id);
    return branch;
  }

  /** Loads the order and checks the caller may act on its branch; 404 otherwise. */
  async function visibleOrder(caller: StaffCaller, orderId: string) {
    const [row] = await db
      .select({ order: schema.orders, branch: schema.branches })
      .from(schema.orders)
      .innerJoin(schema.branches, eq(schema.branches.id, schema.orders.branchId))
      .where(eq(schema.orders.id, orderId));
    if (!row || !caller.canSee(row.branch)) throw notFound("Order not found.");
    // READY, undo, collected, recall and cancel: only at an approved restaurant
    await requireApprovedBranch(db, row.branch.id);
    return row.order;
  }

  const loadOrder = async (orderId: string) =>
    (await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)))[0] as OrderRow;

  /** Runs one transition on a visible order and returns the saved order. */
  async function transition(
    caller: StaffCaller,
    orderId: string,
    fn: (state: OrderState, now: Date, actor: Actor) => TransitionResult,
  ) {
    await visibleOrder(caller, orderId);
    const now = new Date();
    const result = await applyOrderTransition(db, orderId, (state) => fn(state, now, caller.actor));
    if (!result.ok) {
      const { error } = result;
      if (error.code === "order_not_found") throw notFound("Order not found.");
      throw refused(error);
    }
    return loadOrder(orderId);
  }

  /**
   * Schedules the commit at the end of the window. If that fails, the tap still
   * stands: the worker's sweep commits it a few seconds late (Blueprint §6, safety net).
   */
  async function schedule(order: OrderRow, log: FastifyBaseLogger) {
    if (!order.readyPendingUntil) return;
    try {
      await scheduleReadyCommit(db, {
        orderId: order.id,
        pendingUntil: order.readyPendingUntil.getTime(),
      });
    } catch (error) {
      log.error({ err: error, orderId: order.id }, "could not schedule the READY commit");
    }
  }

  async function startReady(caller: StaffCaller, orderId: string, log: FastifyBaseLogger) {
    const order = await transition(caller, orderId, requestReady);
    // Other tablets show the countdown at once; customers never hear of it
    await live.publishStaff(order, "ready_requested");
    await schedule(order, log);
    return order;
  }

  /** The branch's open orders, oldest first. */
  async function openQueue(branchId: string) {
    const rows = await db
      .select()
      .from(schema.orders)
      .where(
        sql`${schema.orders.branchId} = ${branchId} and ${inArray(schema.orders.status, ["WAITING", "READY"])}`,
      )
      .orderBy(schema.orders.createdAt, schema.orders.id);
    return forStaff(rows);
  }

  r.get(
    "/v1/branches/:branchId/orders",
    { onRequest: staff, schema: { params: branchParams } },
    async (request) =>
      openQueue((await visibleBranch(staffOf(request), request.params.branchId)).id),
  );

  /** The phones waiting at the counter (decision 91), for a page without the live updates. */
  r.get(
    "/v1/branches/:branchId/arrivals",
    { onRequest: staff, schema: { params: branchParams } },
    async (request) =>
      arrivals.waiting((await visibleBranch(staffOf(request), request.params.branchId)).id),
  );

  /** History (frame S6): today's closed orders, newest first, for undo and look-ups. */
  r.get(
    "/v1/branches/:branchId/orders/closed",
    { onRequest: staff, schema: { params: branchParams } },
    async (request) => {
      const branch = await visibleBranch(staffOf(request), request.params.branchId);
      const rows = await db
        .select()
        .from(schema.orders)
        .where(
          sql`${schema.orders.branchId} = ${branch.id} and ${schema.orders.serviceDate} = ${serviceDateFor(branch.timezone, new Date())} and ${inArray(schema.orders.status, ["COLLECTED", "CANCELLED", "EXPIRED"])}`,
        )
        .orderBy(desc(schema.orders.closedAt), desc(schema.orders.id))
        .limit(100);
      return forStaff(rows);
    },
  );

  /**
   * Live queue for staff tablets: the open queue first (`queue`), then every change to one
   * of the branch's orders (`order`), the pending READY and closed orders included, so a
   * tablet can show the countdown and drop finished cards. The stream ends after its
   * maximum lifetime; the reconnect checks sign-in and branch access again. `order-qr` says
   * what the customer's order QR screen shows, when the location has one; `arrivals` the phones
   * that scanned first and wait to be accepted (decision 91).
   */
  r.get(
    "/v1/branches/:branchId/stream",
    { onRequest: staff, schema: { params: branchParams } },
    async (request, reply) => {
      const branch = await visibleBranch(staffOf(request), request.params.branchId);
      const stream = live.openStream(reply);
      const sendQueue = async () => {
        const orders = await openQueue(branch.id);
        if (!stream.closed) stream.send("queue", { orders });
      };
      let lastOrderQr = "";
      const sendOrderQr = async () => {
        // The settings may have changed since the stream opened
        const [current] = await db
          .select()
          .from(schema.branches)
          .where(eq(schema.branches.id, branch.id));
        if (!current || stream.closed) return;
        const state = await orderQr.staffView(current);
        const text = JSON.stringify(state);
        if (stream.closed || text === lastOrderQr) return;
        // Most locations have no such screen: nothing to say until one is set up
        if (!state.screen && !lastOrderQr) return;
        lastOrderQr = text;
        stream.send("order-qr", state);
      };
      let lastArrivals = "null";
      const sendArrivals = async () => {
        const [current] = await db
          .select({ settings: schema.branches.settings })
          .from(schema.branches)
          .where(eq(schema.branches.id, branch.id));
        if (!current || stream.closed) return;
        // Null: this location does not scan first (any more)
        const state = scansFirst(current.settings)
          ? {
              receipts: branchSettingsSchema.parse(current.settings).orderQr === "staff",
              waiting: await arrivals.waiting(branch.id),
            }
          : null;
        const text = JSON.stringify(state);
        if (stream.closed || text === lastArrivals) return;
        lastArrivals = text;
        stream.send("arrivals", state);
      };
      const onSignal = async (signal: LiveSignal) => {
        if (stream.closed) return;
        if ("resync" in signal) {
          await sendQueue();
          await sendArrivals();
          return sendOrderQr();
        }
        if (signal.audience === "arrivals") return sendArrivals();
        if (signal.audience === "order_qr") return sendOrderQr();
        const [row] = await db
          .select()
          .from(schema.orders)
          .where(
            sql`${schema.orders.id} = ${signal.orderId} and ${schema.orders.branchId} = ${branch.id}`,
          );
        if (row && !stream.closed) stream.send("order", await one(row));
      };

      let stop: (() => Promise<void>) | undefined;
      stream.onClose(() => void stop?.());
      // A revoked device loses its open stream within REVOKE_CHECK_MS, not at the end of it
      const deviceId = request.device?.deviceId;
      const check = setInterval(() => {
        // An old code leaves the customer's screen by itself: say so here too
        void live.hub.run(branch.id, sendOrderQr);
        // A phone that left makes no sound
        void live.hub.run(branch.id, sendArrivals);
        if (deviceId) {
          void db
            .select({ revokedAt: schema.devices.revokedAt })
            .from(schema.devices)
            .where(eq(schema.devices.id, deviceId))
            .then(
              ([row]) => {
                if (!row || row.revokedAt) stream.close();
              },
              () => undefined,
            );
        }
      }, revokeCheckMs);
      stream.onClose(() => clearInterval(check));
      try {
        const stopWatching = await live.hub.watch(branch.id, onSignal);
        if (stream.closed) await stopWatching();
        else stop = stopWatching;
        // Through the branch's queue, so no change handled before it can arrive after it
        // Who waits first: the screen then knows how it works before it shows the orders
        await live.hub.run(branch.id, sendArrivals);
        await live.hub.run(branch.id, sendQueue);
        await live.hub.run(branch.id, sendOrderQr);
      } catch (error) {
        request.log.error({ err: error }, "could not start a staff stream");
        stream.close();
      }
      return reply;
    },
  );

  /** These customers did not scan: the printed code moves on to the next order. */
  async function skipUnscanned(branchId: string, ids: string[]) {
    const skipped = await db
      .update(schema.orders)
      .set({ skippedAt: sql`now()` })
      .where(
        and(
          eq(schema.orders.branchId, branchId),
          inArray(schema.orders.id, ids),
          eq(schema.orders.status, "WAITING"),
          isNull(schema.orders.scannedAt),
          isNull(schema.orders.skippedAt),
        ),
      )
      .returning();
    for (const order of skipped) await live.publishStaff(order, "skipped");
  }

  /** The keypad: open (or find) today's order for this number, optionally straight to READY. */
  r.post(
    "/v1/branches/:branchId/orders",
    { onRequest: staff, schema: { params: branchParams, body: createBody } },
    async (request, reply) => {
      const caller = staffOf(request);
      const branch = await visibleBranch(caller, request.params.branchId);
      const settings = branchSettingsSchema.parse(branch.settings);
      const parsed = parseOrderNumber(request.body.number, settings.numberFormat);
      if (!parsed.ok) {
        throw new ApiError(
          400,
          "number_out_of_format",
          "This number does not match the location's order numbers.",
          { reason: parsed.error },
        );
      }
      const now = new Date();
      const serviceDate = serviceDateFor(branch.timezone, now);
      await requireMayOpen(db, branch.id, parsed.number, serviceDate);
      if (request.body.skip?.length) await skipUnscanned(branch.id, request.body.skip);
      const { order, created } = await insertOrder(db, {
        branchId: branch.id,
        number: parsed.number,
        serviceDate,
        source: "staff",
        actor: caller.actor,
        now,
      });
      if (created) await live.publishStaff(order, "created");
      const result =
        request.body.ready && order.status === "WAITING" && !order.readyPendingUntil
          ? await startReady(caller, order.id, request.log)
          : order;
      return reply.status(created ? 201 : 200).send(await one(result));
    },
  );

  /** The counter accepts the number on a customer's phone (decision 91). */
  r.post(
    "/v1/branches/:branchId/arrivals/:arrivalId/accept",
    { onRequest: staff, schema: { params: arrivalParams, body: acceptBody } },
    async (request, reply) => {
      const caller = staffOf(request);
      const branch = await visibleBranch(caller, request.params.branchId);
      const { arrivalId } = request.params;
      const { order, created } = await arrivals.accept(
        branch,
        arrivalId,
        request.body?.number,
        caller.actor,
      );
      return reply.status(created ? 201 : 200).send(await one(order));
    },
  );

  /** A customer without a phone, where ORDORAGO gives the numbers: the next one, at once. */
  r.post(
    "/v1/branches/:branchId/arrivals",
    { onRequest: staff, schema: { params: branchParams } },
    async (request, reply) => {
      const caller = staffOf(request);
      const branch = await visibleBranch(caller, request.params.branchId);
      const settings = branchSettingsSchema.parse(branch.settings);
      if (settings.counter !== "first" || settings.orderQr === "staff") {
        throw new ApiError(409, "not_scan_first", "Type this order's number instead.");
      }
      const { order } = await arrivals.withoutPhone(branch, caller.actor);
      return reply.status(201).send(await one(order));
    },
  );

  /**
   * "Undo" just after accepting: the phone waits at the counter again. No PIN, unlike a cancel:
   * it is a slip of the last seconds, and the customer keeps their number.
   */
  r.post(
    "/v1/orders/:orderId/unaccept",
    { onRequest: staff, schema: { params: orderParams } },
    async (request) => {
      const caller = staffOf(request);
      const order = await visibleOrder(caller, request.params.orderId);
      await arrivals.undo(order, caller.actor);
      return one(await loadOrder(order.id));
    },
  );

  /** A branch with an order QR screen, in the given mode; 409 otherwise. */
  async function orderQrBranch(caller: StaffCaller, branchId: string, mode: OrderQrMode) {
    const branch = await visibleBranch(caller, branchId);
    const settings = branchSettingsSchema.parse(branch.settings);
    if (settings.orderQr !== mode || !(await orderQr.hasScreen(branch.id))) {
      throw new ApiError(409, "order_qr_unavailable", "The order QR screen can't do that here.");
    }
    return { branch, settings };
  }

  /** Staff typed the receipt's number: its QR code shows on the customer's screen. */
  r.post(
    "/v1/branches/:branchId/order-qr",
    { onRequest: staff, schema: { params: branchParams, body: orderQrBody } },
    async (request) => {
      const { branch, settings } = await orderQrBranch(
        staffOf(request),
        request.params.branchId,
        "staff",
      );
      await requireOpenBranch(db, branch.id);
      const parsed = parseOrderNumber(request.body.number, settings.numberFormat);
      if (!parsed.ok) {
        throw new ApiError(
          400,
          "number_out_of_format",
          "This number does not match the location's order numbers.",
          { reason: parsed.error },
        );
      }
      await orderQr.show(branch, parsed.number);
      return orderQr.staffView(branch);
    },
  );

  /** Takes the code off the customer's screen. */
  r.post(
    "/v1/branches/:branchId/order-qr/hide",
    { onRequest: staff, schema: { params: branchParams } },
    async (request) => {
      const { branch } = await orderQrBranch(staffOf(request), request.params.branchId, "staff");
      await orderQr.hide(branch);
      return orderQr.staffView(branch);
    },
  );

  /** Automatic numbers: this customer didn't scan, give the next one a new number. */
  r.post(
    "/v1/branches/:branchId/order-qr/next",
    { onRequest: staff, schema: { params: branchParams, body: orderQrBody } },
    async (request) => {
      const { branch } = await orderQrBranch(staffOf(request), request.params.branchId, "auto");
      await requireOpenBranch(db, branch.id);
      await orderQr.skip(branch, request.body.number);
      return orderQr.staffView(branch);
    },
  );

  /** A code for this order alone, shown to its customer when the counter is very busy. */
  r.post(
    "/v1/orders/:orderId/code",
    { onRequest: staff, schema: { params: orderParams } },
    async (request) => {
      const caller = staffOf(request);
      const order = await visibleOrder(caller, request.params.orderId);
      if (order.status !== "WAITING" && order.status !== "READY") {
        throw new ApiError(409, "order_closed", "This order is closed.");
      }
      return {
        ticket: await orderQr.ticketFor(await visibleBranch(caller, order.branchId), order),
      };
    },
  );

  r.post(
    "/v1/orders/:orderId/ready",
    { onRequest: staff, schema: { params: orderParams } },
    async (request, reply) => {
      const order = await startReady(staffOf(request), request.params.orderId, request.log);
      return reply.status(202).send(await one(order));
    },
  );

  /** Undo: a pending READY inside its window, or a COLLECTED order within 2 minutes. */
  r.post(
    "/v1/orders/:orderId/undo",
    { onRequest: staff, schema: { params: orderParams } },
    async (request) => {
      let undidPending = false;
      const order = await transition(
        staffOf(request),
        request.params.orderId,
        (state, now, actor) => {
          undidPending = state.status !== "COLLECTED";
          return undidPending ? undoReady(state, now, actor) : undoCollect(state, now, actor);
        },
      );
      // A reopened COLLECTED order reaches everyone through the outbox; the undone
      // pending READY only ever showed on staff screens
      if (undidPending) await live.publishStaff(order, "ready_undone");
      return one(order);
    },
  );

  r.post(
    "/v1/orders/:orderId/collected",
    { onRequest: staff, schema: { params: orderParams } },
    async (request) => one(await transition(staffOf(request), request.params.orderId, collect)),
  );

  /** "Not ready yet": READY back to WAITING, no dialog (decision 28). */
  r.post(
    "/v1/orders/:orderId/recall",
    { onRequest: staff, schema: { params: orderParams } },
    async (request) => one(await transition(staffOf(request), request.params.orderId, recall)),
  );

  /** "The customer never came": closes a READY order as not collected (decision 87). */
  r.post(
    "/v1/orders/:orderId/not-collected",
    { onRequest: staff, schema: { params: orderParams } },
    async (request) =>
      one(await transition(staffOf(request), request.params.orderId, notCollected)),
  );

  r.post(
    "/v1/orders/:orderId/cancel",
    { onRequest: staff, schema: { params: orderParams, body: cancelBody } },
    async (request) => {
      // Cancelling names a person (CLAUDE.md rule 12, ux.md §3): on a shared device, their
      // staff PIN says who. The order must be visible before any PIN is tried.
      let caller = staffOf(request);
      const { reason, pin } = request.body;
      const device = request.device;
      if (device) {
        await visibleOrder(caller, request.params.orderId);
        if (!pin) throw new ApiError(403, "pin_required", "Cancelling needs a staff PIN.");
        const holder = await pins.verify(device.deviceId, device.branchId, pin);
        caller = {
          ...caller,
          actor: { kind: "staff", deviceId: device.deviceId, staffPinId: holder.id },
        };
      }
      return one(
        await transition(caller, request.params.orderId, (state, now, actor) =>
          cancel(state, now, actor, { confirmed: true, reason }),
        ),
      );
    },
  );
}
