// Live updates (Blueprint §6): what the worker and the API publish so open customer
// pages and staff screens update. A message only names the order that changed. The API
// re-reads the order and builds each stream's own view, so a message never carries order
// data and a customer stream can only ever show the customer view.
import { z } from "zod";

/** Key prefix of the live channels when none is given (tests use their own). */
export const DEFAULT_LIVE_PREFIX = "ordorago";

/** Comment sent on every open stream so proxies and phones keep the connection. */
export const HEARTBEAT_MS = 25_000;

const orderMessageSchema = z.strictObject({
  orderId: z.uuid(),
  /**
   * "all": published by the worker from an outbox row; customer pages and staff screens.
   * "staff": a change customers never see (a new order, the pending READY, its undo),
   * published by the API after its transaction. Customer streams ignore these.
   */
  audience: z.enum(["all", "staff"]),
  /** The outbox kind ("order.ready", …) or the staff event ("created", "ready_requested", …). */
  kind: z.string().min(1).max(64),
});

/**
 * What the order QR screen shows changed (a new code, a scan, the setting, the screen itself).
 * It names nothing: order QR screens and staff tablets read the new state from the API.
 */
const orderQrMessageSchema = z.strictObject({ audience: z.literal("order_qr") });

/**
 * A phone scanned first, came back or was accepted (decision 91). It names nothing: staff screens
 * read who waits now from the API.
 */
const arrivalsMessageSchema = z.strictObject({ audience: z.literal("arrivals") });

export const liveMessageSchema = z.union([
  orderMessageSchema,
  orderQrMessageSchema,
  arrivalsMessageSchema,
]);
export type OrderLiveMessage = z.infer<typeof orderMessageSchema>;
export type LiveMessage = z.infer<typeof liveMessageSchema>;

/** One channel per branch: an API instance listens only to branches with open streams. */
export const liveChannel = (prefix: string, branchId: string) => `${prefix}:live:${branchId}`;

/** Changes that move other customers' queue positions: an order leaves or rejoins WAITING. */
export const QUEUE_KINDS: ReadonlySet<string> = new Set([
  "order.ready",
  "order.recalled",
  "order.cancelled",
  "order.expired",
]);

/** The message, or null for anything that is not one (ignored, never trusted). */
export function parseLiveMessage(raw: string): LiveMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = liveMessageSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
