// Live updates in the API (Blueprint §6): the Redis hub, the customer fan-out, the staff-only
// publishes and the open SSE responses, which are all ended when the server shuts down.
import type { Database } from "@ordorago/db";
import { HEARTBEAT_MS, liveChannel, type LiveMessage } from "@ordorago/shared/live";
import type { FastifyBaseLogger, FastifyReply } from "fastify";
import type { Redis } from "ioredis";
import { CustomerFeed } from "./customer-feed.ts";
import { LiveHub } from "./hub.ts";
import { openEventStream, type EventStream } from "./sse.ts";

export interface LiveOptions {
  /** Channel prefix; the worker publishes under the same one. */
  prefix: string;
  heartbeatMs?: number;
  /** After this the stream closes and the browser reconnects (sign-in is checked again). */
  maxStreamMs?: number;
}

export type Live = ReturnType<typeof createLive>;

const MAX_STREAM_MS = 15 * 60_000;

export function createLive(deps: {
  db: Database;
  redis: Redis;
  log: FastifyBaseLogger;
  options: LiveOptions;
}) {
  const { db, redis, log, options } = deps;
  // A connection in subscriber mode can do nothing else, so it gets its own (named, so it
  // shows up clearly in Redis CLIENT LIST)
  const subscriber = redis.duplicate({ connectionName: `${options.prefix}:live` });
  const hub = new LiveHub(subscriber, options.prefix, log);
  const customers = new CustomerFeed(hub, db);
  const open = new Set<EventStream>();

  return {
    hub,
    customers,

    openStream(reply: FastifyReply): EventStream {
      const stream = openEventStream(reply, {
        heartbeatMs: options.heartbeatMs ?? HEARTBEAT_MS,
        maxMs: options.maxStreamMs ?? MAX_STREAM_MS,
      });
      open.add(stream);
      stream.onClose(() => open.delete(stream));
      return stream;
    },

    /**
     * A change only staff screens show (a new order, the pending READY, its undo). Written
     * after the transaction; if Redis is down, tablets catch up on their next snapshot.
     */
    async publishStaff(order: { id: string; branchId: string }, kind: string) {
      const message: LiveMessage = { orderId: order.id, audience: "staff", kind };
      try {
        await redis.publish(liveChannel(options.prefix, order.branchId), JSON.stringify(message));
      } catch (error) {
        log.error({ err: error, orderId: order.id }, "could not publish a staff update");
      }
    },

    /** The order QR screen's state changed: it and the staff tablets read it again. */
    async publishOrderQr(branchId: string) {
      const message: LiveMessage = { audience: "order_qr" };
      try {
        await redis.publish(liveChannel(options.prefix, branchId), JSON.stringify(message));
      } catch (error) {
        log.error({ err: error, branchId }, "could not publish an order QR update");
      }
    },

    /** Ends every open stream (the browsers reconnect to another instance). */
    endStreams() {
      for (const stream of [...open]) stream.close();
    },

    close() {
      subscriber.disconnect();
    },
  };
}
