// The only way order state is written (CLAUDE.md rule 2): the order row, its order_events
// row and, when customers must hear about it, an outbox row, all in ONE transaction. The
// rules themselves live in @ordorago/shared/orders; this file only loads and saves.
import {
  createOrder,
  type Actor,
  type OrderEvent,
  type OrderSource,
  type OrderState,
  type TransitionResult,
} from "@ordorago/shared/orders";
import { eq, sql } from "drizzle-orm";
import type { Database } from "./client.ts";
import { orderEvents, orders, outbox } from "./schema.ts";

type OrderRow = typeof orders.$inferSelect;

export type ApplyResult = TransitionResult | { ok: false; error: { code: "order_not_found" } };

const toState = (row: OrderRow): OrderState => ({
  number: row.number,
  source: row.source,
  status: row.status,
  createdAt: row.createdAt,
  readyPendingUntil: row.readyPendingUntil,
  readyAt: row.readyAt,
  acknowledgedAt: row.acknowledgedAt,
  collectedAt: row.collectedAt,
  cancelledAt: row.cancelledAt,
  closedAt: row.closedAt,
});

const eventRow = (orderId: string, event: OrderEvent) => ({
  orderId,
  type: event.type,
  actorKind: event.actor.kind,
  actorUserId: event.actor.kind === "staff" ? event.actor.userId : null,
  payload: event.payload,
  createdAt: event.at,
});

/**
 * Opens the order for this branch, number and service day, or returns the open one that
 * already exists: every phone typing the same number follows one shared order.
 */
export async function insertOrder(
  db: Database,
  input: {
    branchId: string;
    number: string;
    serviceDate: string;
    source: OrderSource;
    publicToken: string;
    actor: Actor;
    now: Date;
  },
): Promise<{ order: OrderRow; created: boolean }> {
  const created = createOrder(input);

  return db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(orders)
      .values({
        branchId: input.branchId,
        number: input.number,
        serviceDate: input.serviceDate,
        source: input.source,
        publicToken: input.publicToken,
        createdAt: input.now,
      })
      .onConflictDoNothing({
        target: [orders.branchId, orders.number, orders.serviceDate],
        where: sql`${orders.status} in ('WAITING', 'READY')`,
      })
      .returning();

    if (inserted) {
      await tx.insert(orderEvents).values(eventRow(inserted.id, created.event));
      return { order: inserted, created: true };
    }

    // Another phone opened it first (its transaction has committed by now)
    const [existing] = (await tx
      .select()
      .from(orders)
      .where(
        sql`${orders.branchId} = ${input.branchId} and ${orders.number} = ${input.number}
            and ${orders.serviceDate} = ${input.serviceDate}
            and ${orders.status} in ('WAITING', 'READY')`,
      )) as [OrderRow];
    return { order: existing, created: false };
  });
}

/**
 * Locks the order, runs one state-machine transition on it and saves the result. A refused
 * transition writes nothing. Concurrent calls on one order run one after the other.
 */
export async function applyOrderTransition(
  db: Database,
  orderId: string,
  transition: (state: OrderState) => TransitionResult,
): Promise<ApplyResult> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
    if (!row) return { ok: false, error: { code: "order_not_found" } };

    const result = transition(toState(row));
    if (!result.ok) return result;
    const { state, event, outbox: message } = result.value;

    await tx
      .update(orders)
      .set({
        status: state.status,
        readyPendingUntil: state.readyPendingUntil,
        readyAt: state.readyAt,
        acknowledgedAt: state.acknowledgedAt,
        collectedAt: state.collectedAt,
        cancelledAt: state.cancelledAt,
        closedAt: state.closedAt,
      })
      .where(eq(orders.id, orderId));

    const [saved] = (await tx
      .insert(orderEvents)
      .values(eventRow(orderId, event))
      .returning({ id: orderEvents.id })) as [{ id: number }];

    if (message) {
      await tx.insert(outbox).values({ orderId, eventId: saved.id, kind: message.kind });
    }
    return result;
  });
}
