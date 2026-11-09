// Public customer endpoints (Blueprint §7). No account and no cookie: the order's 128-bit
// public token is the customer's only credential. Customers see their order's state, a real
// queue position and the branch's public details, never the pending READY window, staff,
// ids or other orders.
import {
  applyOrderTransition,
  findBranchByCode,
  insertOrder,
  schema,
  sql,
  eq,
  type Database,
} from "@ordorago/db";
import { parseOrderNumber } from "@ordorago/shared/number-format";
import { acknowledge, customerView, type Actor } from "@ordorago/shared/orders";
import { branchSettingsSchema } from "@ordorago/shared/schemas";
import { serviceDateFor } from "@ordorago/shared/service-date";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError, notFound } from "../errors.ts";

type BranchRow = typeof schema.branches.$inferSelect;
type OrderRow = typeof schema.orders.$inferSelect;

const customer: Actor = { kind: "customer" };

// Malformed codes and tokens answer 404 like unknown ones, without a query: a guesser learns
// nothing about which part was wrong. (Fastify answers 414 above 100 characters.)
const CODE = /^[A-Za-z0-9]{8}$/;
/** The token's exact shape: 22 base64url characters. */
const TOKEN = /^[A-Za-z0-9_-]{22}$/;
const codeParams = z.object({ code: z.string() });
const tokenParams = z.object({ token: z.string() });
const connectBody = z.strictObject({ number: z.string().max(64) });

const notFoundOrder = () => notFound("Order not found.");

export function publicRoutes(app: FastifyInstance, deps: { db: Database }) {
  const { db } = deps;
  const r = app.withTypeProvider<ZodTypeProvider>();

  async function branchByCode(code: string) {
    if (!CODE.test(code)) throw notFound("Branch not found.");
    const branch = await findBranchByCode(db, code);
    if (!branch) throw notFound("Branch not found.");
    return { branch, code: code.toLowerCase() };
  }

  async function orderByToken(token: string) {
    if (!TOKEN.test(token)) throw notFoundOrder();
    const [row] = await db
      .select({ order: schema.orders, branch: schema.branches })
      .from(schema.orders)
      .innerJoin(schema.branches, eq(schema.branches.id, schema.orders.branchId))
      .where(eq(schema.orders.publicToken, token));
    if (!row) throw notFoundOrder();
    return row;
  }

  async function counterCodeOf(branchId: string) {
    const [qr] = await db
      .select({ code: schema.qrCodes.shortCode })
      .from(schema.qrCodes)
      .where(sql`${schema.qrCodes.branchId} = ${branchId} and ${schema.qrCodes.kind} = 'counter'`)
      .orderBy(schema.qrCodes.createdAt)
      .limit(1);
    return qr?.code ?? null;
  }

  /** Orders opened earlier today at this branch that are still waiting. Real data only. */
  async function queuePosition(order: OrderRow) {
    const [row] = await db
      .select({ ahead: sql<number>`count(*)::int` })
      .from(schema.orders)
      .where(
        sql`${schema.orders.branchId} = ${order.branchId}
          and ${schema.orders.serviceDate} = ${order.serviceDate}
          and ${schema.orders.status} = 'WAITING'
          and (${schema.orders.createdAt}, ${schema.orders.id}) < (${order.createdAt.toISOString()}::timestamptz, ${order.id}::uuid)`,
      );
    return row?.ahead ?? 0;
  }

  async function cancelReasonOf(order: OrderRow) {
    const [event] = await db
      .select({ payload: schema.orderEvents.payload })
      .from(schema.orderEvents)
      .where(
        sql`${schema.orderEvents.orderId} = ${order.id} and ${schema.orderEvents.type} = 'cancelled'`,
      )
      .orderBy(sql`${schema.orderEvents.id} desc`)
      .limit(1);
    const reason = event?.payload.reason;
    return typeof reason === "string" ? reason : null;
  }

  /** The only shape of an order a customer ever receives. */
  async function toCustomerDto(order: OrderRow, branch: BranchRow) {
    const view = customerView({
      number: order.number,
      source: order.source,
      status: order.status,
      createdAt: order.createdAt,
      readyPendingUntil: order.readyPendingUntil,
      readyAt: order.readyAt,
      acknowledgedAt: order.acknowledgedAt,
      collectedAt: order.collectedAt,
      cancelledAt: order.cancelledAt,
      closedAt: order.closedAt,
      readyCycle: order.readyCycle,
      recalledAt: order.recalledAt,
    });
    // Hidden while the recall message shows: one message per screen (decision 29)
    const waitingInLine = view.status === "WAITING" && !view.recalled;
    return {
      number: order.number,
      status: view.status,
      acknowledged: view.acknowledged,
      recalled: view.recalled,
      queuePosition: waitingInLine ? await queuePosition(order) : null,
      cancelReason: view.status === "CANCELLED" ? await cancelReasonOf(order) : null,
      branch: {
        code: await counterCodeOf(branch.id),
        name: branch.name,
        logoUrl: branch.logoUrl,
        pickupText: branch.pickupText,
      },
    };
  }

  r.get("/v1/public/branches/:code", { schema: { params: codeParams } }, async (request) => {
    const { branch, code } = await branchByCode(request.params.code);
    const settings = branchSettingsSchema.parse(branch.settings);
    return {
      code,
      name: branch.name,
      logoUrl: branch.logoUrl,
      pickupText: branch.pickupText,
      defaultLocale: branch.defaultLocale,
      languages: settings.languages,
      numberFormat: settings.numberFormat,
    };
  });

  /**
   * Connect: open (or join) today's order for this number. Limited per address, since each
   * new order appears on the staff queue: 30 a minute still lets a whole room on one Wi-Fi
   * connect at once.
   */
  r.post(
    "/v1/public/branches/:code/connect",
    {
      schema: { params: codeParams, body: connectBody },
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const { branch } = await branchByCode(request.params.code);
      const settings = branchSettingsSchema.parse(branch.settings);
      const parsed = parseOrderNumber(request.body.number, settings.numberFormat);
      if (!parsed.ok) {
        throw new ApiError(
          400,
          "number_out_of_format",
          "This number does not match the restaurant's order numbers.",
          { reason: parsed.error },
        );
      }
      const now = new Date();
      const { order, created } = await insertOrder(db, {
        branchId: branch.id,
        number: parsed.number,
        serviceDate: serviceDateFor(branch.timezone, now),
        source: "customer",
        actor: customer,
        now,
      });
      return reply
        .status(created ? 201 : 200)
        .send({ token: order.publicToken, order: await toCustomerDto(order, branch) });
    },
  );

  /** Status, polled by the page on load and after the phone wakes up. Limited per token. */
  r.get(
    "/v1/public/orders/:token",
    {
      schema: { params: tokenParams },
      config: {
        rateLimit: {
          max: 120,
          timeWindow: "1 minute",
          keyGenerator: (request) => `order:${(request.params as { token?: string }).token}`,
        },
      },
    },
    async (request) => {
      const { order, branch } = await orderByToken(request.params.token);
      return toCustomerDto(order, branch);
    },
  );

  /** "I'm coming". Any phone following the order may tap it; the first time counts. */
  r.post(
    "/v1/public/orders/:token/acknowledge",
    {
      schema: { params: tokenParams },
      config: {
        rateLimit: {
          max: 20,
          timeWindow: "1 minute",
          keyGenerator: (request) => `ack:${(request.params as { token?: string }).token}`,
        },
      },
    },
    async (request) => {
      const { order, branch } = await orderByToken(request.params.token);
      const result = await applyOrderTransition(db, order.id, (s) =>
        acknowledge(s, new Date(), customer),
      );
      if (!result.ok && result.error.code !== "already_acknowledged") {
        if (result.error.code === "order_not_found") throw notFoundOrder();
        throw new ApiError(409, result.error.code, `This order cannot do that now.`);
      }
      const [saved] = await db.select().from(schema.orders).where(eq(schema.orders.id, order.id));
      return toCustomerDto(saved ?? order, branch);
    },
  );
}
