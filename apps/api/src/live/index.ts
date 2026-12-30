// Live updates in the API (Blueprint §6): the hub, the customer fan-out, the staff-only
// publishes and the open SSE responses, which are all ended when the server shuts down.
import type { Database, LiveBus } from "@ordorago/db";
import { HEARTBEAT_MS, liveChannel, type LiveMessage } from "@ordorago/shared/live";
import type { FastifyBaseLogger, FastifyReply } from "fastify";
import { CustomerFeed } from "./customer-feed.ts";
import { LiveHub } from "./hub.ts";
import { openEventStream, type EventStream, type HandOver } from "./sse.ts";

export interface LiveOptions {
  /** Channel prefix; the worker publishes under the same one. */
  prefix: string;
  heartbeatMs?: number;
  /** After this the stream closes and the browser reconnects (sign-in is checked again). */
  maxStreamMs?: number;
  /** How long a browser waits before it reconnects. */
  retryMs?: number;
  /** Set where streams don't leave through Node's HTTP server. */
  handOver?: HandOver;
}

export type Live = ReturnType<typeof createLive>;

const MAX_STREAM_MS = 15 * 60_000;

export function createLive(deps: {
  db: Database;
  bus: LiveBus;
  log: FastifyBaseLogger;
  options: LiveOptions;
}) {
  const { db, bus, log, options } = deps;
  const hub = new LiveHub(bus, options.prefix, log);
  const customers = new CustomerFeed(hub, db);
  const open = new Set<EventStream>();

  return {
    hub,
    customers,

    openStream(reply: FastifyReply): EventStream {
      const stream = openEventStream(reply, {
        heartbeatMs: options.heartbeatMs ?? HEARTBEAT_MS,
        maxMs: options.maxStreamMs ?? MAX_STREAM_MS,
        ...(options.retryMs ? { retryMs: options.retryMs } : {}),
        ...(options.handOver ? { handOver: options.handOver } : {}),
      });
      open.add(stream);
      stream.onClose(() => open.delete(stream));
      return stream;
    },

    /**
     * A change only staff screens show (a new order, the pending READY, its undo). Written
     * after the transaction; if that fails, tablets catch up on their next snapshot.
     */
    async publishStaff(order: { id: string; branchId: string }, kind: string) {
      const message: LiveMessage = { orderId: order.id, audience: "staff", kind };
      try {
        await bus.publish(liveChannel(options.prefix, order.branchId), JSON.stringify(message));
      } catch (error) {
        log.error({ err: error, orderId: order.id }, "could not publish a staff update");
      }
    },

    /** The order QR screen's state changed: it and the staff tablets read it again. */
    async publishOrderQr(branchId: string) {
      const message: LiveMessage = { audience: "order_qr" };
      try {
        await bus.publish(liveChannel(options.prefix, branchId), JSON.stringify(message));
      } catch (error) {
        log.error({ err: error, branchId }, "could not publish an order QR update");
      }
    },

    /** Who waits at the counter changed (decision 91). */
    async publishArrivals(branchId: string) {
      const message: LiveMessage = { audience: "arrivals" };
      try {
        await bus.publish(liveChannel(options.prefix, branchId), JSON.stringify(message));
      } catch (error) {
        log.error({ err: error, branchId }, "could not publish an arrivals update");
      }
    },

    /** Ends every open stream (the browsers reconnect to another instance). */
    endStreams() {
      for (const stream of [...open]) stream.close();
    },
  };
}
