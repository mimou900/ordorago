// The stale-alert rule (Blueprint §6): before sending, the worker checks that the order is
// still where the alert assumed it was. A recall, a new READY cycle, an acknowledgement or a
// closed order turns an alert queued earlier into a no-op.
import type { OrderState } from "./state-machine.ts";

export type AlertKind = "ready" | "reminder" | "cancelled" | "correction";

/** What every queued alert job carries: its kind and the READY cycle it belongs to. */
export interface AlertJob {
  kind: AlertKind;
  cycle: number;
}

export function isAlertCurrent(order: OrderState, job: AlertJob): boolean {
  const sameCycle = order.readyCycle === job.cycle;
  switch (job.kind) {
    case "ready":
      return order.status === "READY" && sameCycle;
    case "reminder":
      return order.status === "READY" && sameCycle && order.acknowledgedAt === null;
    case "correction":
      return order.status === "WAITING" && sameCycle && order.recalledAt !== null;
    case "cancelled":
      return order.status === "CANCELLED";
  }
}
