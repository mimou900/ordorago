// Order metrics, computed from order_events (the audit log is the source of every metric).
import type { OrderEvent } from "./state-machine.ts";

/**
 * READY to collected, from the LAST READY before the final collection: after a recall the
 * first READY was a mistake, so it must not inflate the wait at the counter.
 */
export function readyToCollectedMs(events: readonly OrderEvent[]): number | null {
  const collectedIndex = events.findLastIndex((e) => e.type === "collected");
  const collected = events[collectedIndex];
  if (!collected) return null;
  const ready = events.slice(0, collectedIndex).findLast((e) => e.type === "ready");
  if (!ready) return null;
  return collected.at.getTime() - ready.at.getTime();
}

/** Recalls on one order; summed per branch so owners can see how often READY is mis-tapped. */
export const recallCount = (events: readonly OrderEvent[]) =>
  events.filter((e) => e.type === "ready_recalled").length;
