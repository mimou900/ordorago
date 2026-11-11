// Web push alerts (Task 15, decisions 35 and 36). The worker is the only sender (rule 2):
// READY, the re-alerts every 30 s until "I'm coming", the recall correction and cancelled.
//
// Every send is recorded first (rule 3): one notifications row per subscription, kind, READY
// cycle, re-alert number (seq) and attempt, inserted before the request goes out. A row that
// already exists means this alert was handled, so a retried job or a replayed outbox row
// never sends twice. requested → provider_accepted or failed; accepted is not "seen".
import type { KeyObject } from "node:crypto";
import { and, eq, isNull, openSecret, schema, sql, type Database } from "@ordorago/db";
import { isAlertCurrent, type AlertKind, type OrderState } from "@ordorago/shared/orders";
import { MAX_REALERTS, REALERT_EVERY_MS, pushMessage } from "@ordorago/shared/push";
import webpush from "web-push";
import type { Logger } from "./log.ts";

export interface PushTarget {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface SendOptions {
  /** Seconds the push service may hold the message for a phone that is offline. */
  ttlSeconds: number;
  urgency: "high" | "normal";
  /** A newer message with the same topic replaces an undelivered older one. */
  topic: string;
}

/** Sends one encrypted push; throws PushSendError on refusal. */
export type PushSend = (target: PushTarget, payload: string, options: SendOptions) => Promise<void>;

/** A refusal from the push service: only the status code, never its body (it can hold the endpoint). */
export class PushSendError extends Error {
  readonly statusCode: number | null;
  constructor(statusCode: number | null) {
    super(statusCode === null ? "push failed" : `push service answered ${statusCode}`);
    this.statusCode = statusCode;
  }
}

export interface Vapid {
  publicKey: string;
  privateKey: string;
  /** mailto: or https: contact for the push services. */
  subject: string;
}

export function webPushSender(vapid: Vapid): PushSend {
  return async (target, payload, options) => {
    try {
      await webpush.sendNotification(target, payload, {
        TTL: options.ttlSeconds,
        urgency: options.urgency,
        topic: options.topic,
        vapidDetails: vapid,
        timeout: 10_000,
      });
    } catch (error) {
      const status = (error as { statusCode?: unknown }).statusCode;
      throw new PushSendError(typeof status === "number" ? status : null);
    }
  };
}

export type AlertResult =
  { result: "stale" } | { result: "done"; sent: number; failed: number; skipped: number };

/** How long a push is worth delivering: a READY alert an hour late helps no one. */
const TTL_SECONDS = { ready: 900, reminder: 60, correction: 900, cancelled: 3600 } as const;

export function createPushAlerts(
  db: Database,
  options: { key: KeyObject; send: PushSend; log: Logger },
) {
  const { key, send, log } = options;

  async function load(orderId: string) {
    const [row] = await db
      .select({
        order: schema.orders,
        pickupText: schema.branches.pickupText,
        code: sql<string | null>`(
          select short_code from qr_codes
          where branch_id = ${schema.orders.branchId} and kind = 'counter'
          order by created_at limit 1
        )`,
      })
      .from(schema.orders)
      .innerJoin(schema.branches, eq(schema.branches.id, schema.orders.branchId))
      .where(eq(schema.orders.id, orderId));
    return row;
  }

  /** The phones to alert: all live push subscriptions; a correction only reaches phones
   * that were told READY in that cycle (Blueprint §6). */
  async function recipients(orderId: string, kind: AlertKind, cycle: number) {
    const live = await db
      .select()
      .from(schema.subscriptions)
      .where(
        and(
          eq(schema.subscriptions.orderId, orderId),
          eq(schema.subscriptions.channel, "webpush"),
          isNull(schema.subscriptions.revokedAt),
        ),
      );
    if (kind !== "correction") return live;
    const told = await db
      .select({ id: schema.notifications.subscriptionId })
      .from(schema.notifications)
      .where(
        and(
          eq(schema.notifications.orderId, orderId),
          eq(schema.notifications.kind, "ready"),
          eq(schema.notifications.cycle, cycle),
          eq(schema.notifications.status, "provider_accepted"),
        ),
      );
    const ids = new Set(told.map((t) => t.id));
    return live.filter((s) => ids.has(s.id));
  }

  /**
   * Sends one alert to every phone following the order, unless the order has moved on
   * (stale: a recall, a new cycle, "I'm coming" or a closed order turn it into a no-op).
   */
  async function alert(
    orderId: string,
    kind: AlertKind,
    cycle: number,
    seq = 0,
  ): Promise<AlertResult> {
    const row = await load(orderId);
    if (!row || !row.code) return { result: "stale" };
    const state = row.order as unknown as OrderState;
    if (!isAlertCurrent(state, { kind, cycle })) return { result: "stale" };

    let sent = 0;
    let failed = 0;
    let skipped = 0;
    for (const subscription of await recipients(orderId, kind, cycle)) {
      // Claim this alert for this phone first; an existing row means it was handled
      const [claimed] = await db
        .insert(schema.notifications)
        .values({
          orderId,
          subscriptionId: subscription.id,
          channel: "webpush",
          kind,
          cycle,
          seq,
          attempt: 1,
          status: "requested",
        })
        .onConflictDoNothing()
        .returning({ id: schema.notifications.id });
      if (!claimed) {
        skipped += 1;
        continue;
      }

      let target: PushTarget;
      try {
        target = JSON.parse(openSecret(key, subscription.endpointEncrypted ?? "")) as PushTarget;
      } catch {
        // Sealed with another key (rotated) or damaged: this phone can't be reached
        await mark(claimed.id, "failed", "unreadable_subscription");
        failed += 1;
        continue;
      }
      const payload = pushMessage(subscription.locale, kind, {
        number: row.order.number,
        pickupText: row.pickupText,
        code: row.code,
      });
      try {
        await send(target, JSON.stringify(payload), {
          ttlSeconds: TTL_SECONDS[kind],
          urgency: "high",
          // Re-alerts replace an undelivered earlier one for the same order
          topic: `o${row.order.readyCycle}${row.order.id.replaceAll("-", "").slice(0, 24)}`,
        });
        await mark(claimed.id, "provider_accepted", null);
        sent += 1;
      } catch (error) {
        const status = error instanceof PushSendError ? error.statusCode : null;
        await mark(claimed.id, "failed", status === null ? "network" : `http_${status}`);
        failed += 1;
        // Gone for good (the phone unsubscribed or the browser was reset): stop trying it
        if (status === 404 || status === 410) {
          await db
            .update(schema.subscriptions)
            .set({ revokedAt: new Date() })
            .where(eq(schema.subscriptions.id, subscription.id));
        }
        log.warn("push failed", {
          orderId,
          kind,
          seq,
          error: status === null ? "network" : `http_${status}`,
        });
      }
    }
    return { result: "done", sent, failed, skipped };
  }

  async function mark(id: string, status: "provider_accepted" | "failed", error: string | null) {
    await db
      .update(schema.notifications)
      .set({ status, error, updatedAt: new Date() })
      .where(eq(schema.notifications.id, id));
  }

  return { alert };
}

export type PushAlerts = ReturnType<typeof createPushAlerts>;

/**
 * What the worker does with web push for each outbox row and each re-alert job. READY sends
 * the first alert and books the first re-alert; each re-alert books the next until "I'm
 * coming" (or the order moves on) makes it stale, or MAX_REALERTS is reached.
 */
export function createPushJobs(
  db: Database,
  alerts: PushAlerts,
  schedule: (
    data: { orderId: string; cycle: number; seq: number },
    delayMs: number,
  ) => Promise<void>,
) {
  async function currentCycle(orderId: string) {
    const [row] = await db
      .select({ cycle: schema.orders.readyCycle })
      .from(schema.orders)
      .where(eq(schema.orders.id, orderId));
    return row?.cycle ?? null;
  }

  async function onOutbox(row: { orderId: string; kind: string }) {
    const kind =
      row.kind === "order.ready"
        ? "ready"
        : row.kind === "order.recalled"
          ? "correction"
          : row.kind === "order.cancelled"
            ? "cancelled"
            : null;
    if (!kind) return;
    const cycle = await currentCycle(row.orderId);
    if (cycle === null) return;
    const outcome = await alerts.alert(row.orderId, kind, cycle, 0);
    if (kind === "ready" && outcome.result === "done") {
      await schedule({ orderId: row.orderId, cycle, seq: 1 }, REALERT_EVERY_MS);
    }
  }

  async function onRealert(data: { orderId: string; cycle: number; seq: number }) {
    const outcome = await alerts.alert(data.orderId, "reminder", data.cycle, data.seq);
    if (outcome.result === "done" && data.seq < MAX_REALERTS) {
      await schedule({ ...data, seq: data.seq + 1 }, REALERT_EVERY_MS);
    }
    return outcome;
  }

  return { onOutbox, onRealert };
}

export type PushJobs = ReturnType<typeof createPushJobs>;
