// The only shape of an order a customer ever receives, over REST and over SSE. Customers see
// their order's state, a real queue position and the branch's public details, never the
// pending READY window, staff, ids or other orders. Loads many orders at once, so a change
// that moves a whole queue costs a few queries, not a few per open phone.
import { inArray, schema, sql, type Database } from "@ordorago/db";
import { logoUrlOfBranch } from "./logo.ts";
import { COLLECTED_UNDO_WINDOW_MS, customerView } from "@ordorago/shared/orders";

type OrderRow = typeof schema.orders.$inferSelect;

export interface CustomerOrderView {
  number: string;
  status: OrderRow["status"];
  acknowledged: boolean;
  recalled: boolean;
  queuePosition: number | null;
  cancelReason: string | null;
  /** When the order was placed (ISO 8601): the App Clip's order card counts the real
   * waiting time from it on the phone. */
  since: string;
  branch: { code: string | null; name: string; logoUrl: string | null; pickupText: string };
}

export interface CustomerViewResult {
  view: CustomerOrderView;
  /** The order's token now, to check who may still follow it. Never part of the view. */
  token: string;
  /**
   * When nothing about this order can change for the customer any more: when it was
   * cancelled or expired, or when the 2-minute undo after COLLECTED runs out. Null while open.
   */
  endsAt: Date | null;
}

const endsAtOf = (o: OrderRow): Date | null => {
  if (o.status === "CANCELLED" || o.status === "EXPIRED") return o.closedAt ?? new Date(0);
  if (o.status === "COLLECTED") {
    return new Date((o.collectedAt ?? new Date(0)).getTime() + COLLECTED_UNDO_WINDOW_MS);
  }
  return null;
};

/** Customer views of the given orders, by order id. Unknown ids are left out. */
export async function loadCustomerViews(
  db: Database,
  orderIds: readonly string[],
): Promise<Map<string, CustomerViewResult>> {
  const result = new Map<string, CustomerViewResult>();
  if (orderIds.length === 0) return result;

  const rows = await db
    .select({ order: schema.orders, branch: schema.branches, logoUrl: logoUrlOfBranch })
    .from(schema.orders)
    .innerJoin(schema.branches, sql`${schema.branches.id} = ${schema.orders.branchId}`)
    .where(inArray(schema.orders.id, [...orderIds]));
  if (rows.length === 0) return result;

  const branchIds = [...new Set(rows.map((r) => r.branch.id))];

  // The counter QR code of each branch: its public address
  const codes = new Map<string, string>();
  const qrRows = await db
    .select({ branchId: schema.qrCodes.branchId, code: schema.qrCodes.shortCode })
    .from(schema.qrCodes)
    .where(
      sql`${inArray(schema.qrCodes.branchId, branchIds)} and ${schema.qrCodes.kind} = 'counter'`,
    )
    .orderBy(schema.qrCodes.createdAt);
  for (const q of qrRows) if (!codes.has(q.branchId)) codes.set(q.branchId, q.code);

  // Queue position: orders opened earlier the same day at the branch that are still waiting.
  // Real data only. Hidden while the recall message shows: one message per screen (decision 29).
  const inLine = (o: OrderRow) => o.status === "WAITING" && o.recalledAt === null;
  const positions = new Map<string, number>();
  const days = new Map<string, { branchId: string; serviceDate: string }>();
  for (const { order } of rows) {
    if (inLine(order)) {
      days.set(`${order.branchId}|${order.serviceDate}`, order);
    }
  }
  for (const { branchId, serviceDate } of days.values()) {
    const ranked = await db
      .select({
        id: schema.orders.id,
        ahead: sql<number>`(row_number() over (order by ${schema.orders.createdAt}, ${schema.orders.id}) - 1)::int`,
      })
      .from(schema.orders)
      .where(
        sql`${schema.orders.branchId} = ${branchId}
          and ${schema.orders.serviceDate} = ${serviceDate}
          and ${schema.orders.status} = 'WAITING'`,
      );
    for (const r of ranked) positions.set(r.id, r.ahead);
  }

  // The cancel reason code, translated on the page
  const reasons = new Map<string, string>();
  const cancelled = rows.filter((r) => r.order.status === "CANCELLED").map((r) => r.order.id);
  if (cancelled.length > 0) {
    const events = await db
      .selectDistinctOn([schema.orderEvents.orderId], {
        orderId: schema.orderEvents.orderId,
        payload: schema.orderEvents.payload,
      })
      .from(schema.orderEvents)
      .where(
        sql`${inArray(schema.orderEvents.orderId, cancelled)} and ${schema.orderEvents.type} = 'cancelled'`,
      )
      .orderBy(schema.orderEvents.orderId, sql`${schema.orderEvents.id} desc`);
    for (const e of events) {
      const reason = e.payload.reason;
      if (typeof reason === "string") reasons.set(e.orderId, reason);
    }
  }

  for (const { order, branch, logoUrl } of rows) {
    const view = customerView(order);
    result.set(order.id, {
      view: {
        number: order.number,
        status: view.status,
        acknowledged: view.acknowledged,
        recalled: view.recalled,
        queuePosition: inLine(order) ? (positions.get(order.id) ?? 0) : null,
        cancelReason: view.status === "CANCELLED" ? (reasons.get(order.id) ?? null) : null,
        since: order.createdAt.toISOString(),
        branch: {
          code: codes.get(branch.id) ?? null,
          name: branch.name,
          logoUrl,
          pickupText: branch.pickupText,
        },
      },
      token: order.publicToken,
      endsAt: endsAtOf(order),
    });
  }
  return result;
}

/** One order's customer view. */
export async function loadCustomerView(db: Database, orderId: string) {
  return (await loadCustomerViews(db, [orderId])).get(orderId);
}
