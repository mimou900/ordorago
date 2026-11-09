// Live updates from the outbox (Blueprint §6, step 2): each processed outbox row is published
// on its branch's Redis channel, and the API pushes the change to every open page. The
// message names the order only; the API re-reads it. Publishing twice (the reader delivers
// at least once) is harmless: streams send a view only when it changed.
import { eq, schema, type Database } from "@ordorago/db";
import { liveChannel, type LiveMessage } from "@ordorago/shared/live";
import type { Redis } from "ioredis";

export function createLivePublisher(db: Database, redis: Redis, prefix: string) {
  /** Publishes one outbox row. Returns false if its order no longer exists. */
  return async function publishOutboxRow(row: { orderId: string; kind: string }) {
    const [order] = await db
      .select({ branchId: schema.orders.branchId })
      .from(schema.orders)
      .where(eq(schema.orders.id, row.orderId));
    if (!order) return false;
    const message: LiveMessage = { orderId: row.orderId, audience: "all", kind: row.kind };
    await redis.publish(liveChannel(prefix, order.branchId), JSON.stringify(message));
    return true;
  };
}
