// The only way order state is written (CLAUDE.md rule 2): the order row, its order_events
// row and, when customers must hear about it, an outbox row, all in ONE transaction. The
// rules themselves live in @ordorago/shared/orders; this file only loads and saves.
import { randomBytes } from "node:crypto";
import {
  createOrder,
  parseOrderEventPayload,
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
  readyCycle: row.readyCycle,
  recalledAt: row.recalledAt,
});

/** The customer's only credential for an order: 128 random bits, base64url (22 chars). */
export const generatePublicToken = () => randomBytes(16).toString("base64url");

/** Builds the order_events row; throws (rolling back the transaction) on a payload outside the allowlist. */
function eventRow(orderId: string, event: OrderEvent) {
  const check = parseOrderEventPayload(event.type, event.payload);
  if (!check.ok) {
    throw new Error(`personal data guard: ${event.type} payload rejected\n${check.error}`);
  }
  return {
    orderId,
    type: event.type,
    actorKind: event.actor.kind,
    actorUserId: "userId" in event.actor ? event.actor.userId : null,
    actorDeviceId: "deviceId" in event.actor ? event.actor.deviceId : null,
    actorStaffPinId: "deviceId" in event.actor ? (event.actor.staffPinId ?? null) : null,
    payload: event.payload,
    createdAt: event.at,
  };
}

/**
 * Opens the order for this branch, number and service day, or returns the open one that
 * already exists: every phone typing the same number follows one shared order. The public
 * token is always generated here; callers cannot choose it.
 */
export async function insertOrder(
  db: Database,
  input: {
    branchId: string;
    number: string;
    serviceDate: string;
    source: OrderSource;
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
        publicToken: generatePublicToken(),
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
        readyCycle: state.readyCycle,
        recalledAt: state.recalledAt,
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
