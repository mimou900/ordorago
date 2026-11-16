// Web push alerts (Task 15, decisions 35 and 36). The worker is the only sender (rule 2):
// READY, the re-alerts every 30 s until "I'm coming", the recall correction and cancelled.
//
// Every send is recorded first (rule 3): one notifications row per subscription, kind, READY
// cycle, re-alert number (seq) and attempt, inserted before the request goes out, so a
// retried job or a replayed outbox row never sends twice. requested → provider_accepted or
// failed; accepted is not "seen". A claim left at "requested" by a crash is taken over after
// 30 s, and a temporary failure (network, 429, 5xx) is tried again as the next attempt, up to
// 3 (security review).
//
// Sends run in their own "push-alert" jobs, never inside the outbox transaction: a slow push
// service must not hold up live updates for every branch (security review).
import type { KeyObject } from "node:crypto";
import { and, desc, eq, isNull, openSecret, schema, sql, type Database } from "@ordorago/db";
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
  | { result: "stale" }
  | { result: "done"; sent: number; failed: number; skipped: number; retry: number };

/** Attempts per alert and phone, counting the first. */
export const MAX_ATTEMPTS = 3;
/** A claim still "requested" after this long was left behind by a crash. */
const ABANDONED_AFTER_S = 30;
const transient = (status: number | null) => status === null || status === 429 || status >= 500;

/** How long a push is worth delivering: a READY alert an hour late helps no one. */
const TTL_SECONDS = { ready: 900, reminder: 60, correction: 900, cancelled: 3600 } as const;

export function createPushAlerts(
  db: Database,
  options: { key: KeyObject; send: PushSend; log: Logger },
) {
  const { key, send, log } = options;
  let lastKeyErrorAt = 0;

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
    let retry = 0;
    for (const subscription of await recipients(orderId, kind, cycle)) {
      const claimed = await claim(orderId, subscription.id, kind, cycle, seq);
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
        const code = status === null ? "network" : `http_${status}`;
        await mark(claimed.id, "failed", code);
        failed += 1;
        if (transient(status) && claimed.attempt < MAX_ATTEMPTS) retry += 1;
        // Gone for good (the phone unsubscribed or the browser was reset): stop trying it,
        // and keep no more of it than needed (rule 4)
        if (status === 404 || status === 410) {
          await db
            .update(schema.subscriptions)
            .set({ revokedAt: new Date(), endpointEncrypted: null })
            .where(eq(schema.subscriptions.id, subscription.id));
        }
        log.warn("push failed", { orderId, kind, seq, attempt: claimed.attempt, error: code });
      }
    }
    return { result: "done", sent, failed, skipped, retry };
  }

  /**
   * Claims one alert for one phone, or returns null when it is handled or in flight. Each
   * write is a single conditional statement, so two workers never claim the same send.
   */
  async function claim(
    orderId: string,
    subscriptionId: string,
    kind: AlertKind,
    cycle: number,
    seq: number,
  ) {
    const returning = { id: schema.notifications.id, attempt: schema.notifications.attempt };
    const fresh = (attempt: number) =>
      db
        .insert(schema.notifications)
        .values({
          orderId,
          subscriptionId,
          channel: "webpush",
          kind,
          cycle,
          seq,
          attempt,
          status: "requested",
        })
        .onConflictDoNothing()
        .returning(returning);

    const [latest] = await db
      .select()
      .from(schema.notifications)
      .where(
        and(
          eq(schema.notifications.orderId, orderId),
          eq(schema.notifications.subscriptionId, subscriptionId),
          eq(schema.notifications.channel, "webpush"),
          eq(schema.notifications.kind, kind),
          eq(schema.notifications.cycle, cycle),
          eq(schema.notifications.seq, seq),
        ),
      )
      .orderBy(desc(schema.notifications.attempt))
      .limit(1);

    if (!latest) return (await fresh(1))[0] ?? null;
    if (latest.status === "requested") {
      // Left behind by a crash between the claim and the send: take it over
      const [row] = await db
        .update(schema.notifications)
        .set({ updatedAt: new Date() })
        .where(
          and(
            eq(schema.notifications.id, latest.id),
            eq(schema.notifications.status, "requested"),
            sql`${schema.notifications.updatedAt} < now() - make_interval(secs => ${ABANDONED_AFTER_S})`,
          ),
        )
        .returning(returning);
      return row ?? null;
    }
    const temporary =
      latest.status === "failed" &&
      (latest.error === "network" || /^http_(429|5[0-9][0-9])$/.test(latest.error ?? ""));
    if (temporary && latest.attempt < MAX_ATTEMPTS)
      return (await fresh(latest.attempt + 1))[0] ?? null;
    return null;
  }

  /**
   * The first, quiet push to a new subscription ("alerts are on"). Accepted: it is a real
   * browser's, so it is verified and keeps its slot. Refused for good (400, 404, 410): a
   * made-up or dead subscription, deleted. 401/403 mean our own VAPID keys are wrong, so
   * nothing is deleted. A temporary failure asks the queue to try again.
   */
  async function verify(
    subscriptionId: string,
  ): Promise<"verified" | "rejected" | "not_verified" | "skipped"> {
    const [subscription] = await db
      .select()
      .from(schema.subscriptions)
      .where(eq(schema.subscriptions.id, subscriptionId));
    if (!subscription || subscription.revokedAt || subscription.verifiedAt) return "skipped";
    const row = await load(subscription.orderId);
    // Open orders only. A READY order is verified too: the confirmation has its own push
    // topic and tray tag, so it can't replace or hide READY, and an unverified phone would
    // stay first in line to be pushed out (security review)
    if (!row || !row.code || (row.order.status !== "WAITING" && row.order.status !== "READY")) {
      return "skipped";
    }

    let target: PushTarget;
    try {
      target = JSON.parse(openSecret(key, subscription.endpointEncrypted ?? "")) as PushTarget;
    } catch {
      await db.delete(schema.subscriptions).where(eq(schema.subscriptions.id, subscriptionId));
      return "rejected";
    }
    const payload = pushMessage(subscription.locale, "subscribed", {
      number: row.order.number,
      pickupText: row.pickupText,
      code: row.code,
    });
    try {
      await send(target, JSON.stringify(payload), {
        ttlSeconds: 300,
        urgency: "normal",
        // Its own topic: it can never replace a READY waiting at the push service
        topic: `v${row.order.id.replaceAll("-", "").slice(0, 24)}`,
      });
    } catch (error) {
      const status = error instanceof PushSendError ? error.statusCode : null;
      if (status === 400 || status === 404 || status === 410) {
        await db.delete(schema.subscriptions).where(eq(schema.subscriptions.id, subscriptionId));
        return "rejected";
      }
      if (transient(status)) throw new PushRetryLater(1);
      // Our keys, or a subscription made for someone else's key: logged at most once a
      // minute, so a flood can't bury a real misconfiguration (security review)
      const now = Date.now();
      if (now - lastKeyErrorAt > 60_000) {
        lastKeyErrorAt = now;
        log.error("push verification refused: check the VAPID keys", { error: `http_${status}` });
      }
      return "not_verified";
    }
    await db
      .update(schema.subscriptions)
      .set({ verifiedAt: new Date() })
      .where(eq(schema.subscriptions.id, subscriptionId));
    return "verified";
  }

  async function mark(id: string, status: "provider_accepted" | "failed", error: string | null) {
    await db
      .update(schema.notifications)
      .set({ status, error, updatedAt: new Date() })
      .where(eq(schema.notifications.id, id));
  }

  return { alert, verify };
}

export type PushAlerts = ReturnType<typeof createPushAlerts>;

/** One alert to send: what kind, for which READY cycle, and which re-alert (0 = the first). */
export interface PushAlertJob {
  orderId: string;
  kind: AlertKind;
  cycle: number;
  seq: number;
}

/** Thrown so the queue tries the job again: some phones had a temporary failure. */
export class PushRetryLater extends Error {
  constructor(count: number) {
    super(`${count} push(es) to try again`);
  }
}

/**
 * Web push in the worker. An outbox row only queues a "push-alert" job (fast, inside the
 * outbox transaction); the job sends. READY then books the first re-alert, and each re-alert
 * books the next, until "I'm coming" (or the order moving on) makes it stale, or
 * MAX_REALERTS is reached.
 */
export function createPushJobs(
  db: Database,
  alerts: PushAlerts,
  schedule: (job: PushAlertJob, delayMs: number) => Promise<void>,
) {
  async function onOutbox(row: { orderId: string; kind: string }) {
    const kind: AlertKind | null =
      row.kind === "order.ready"
        ? "ready"
        : row.kind === "order.recalled"
          ? "correction"
          : row.kind === "order.cancelled"
            ? "cancelled"
            : null;
    if (!kind) return;
    const [order] = await db
      .select({ cycle: schema.orders.readyCycle })
      .from(schema.orders)
      .where(eq(schema.orders.id, row.orderId));
    if (!order) return;
    await schedule({ orderId: row.orderId, kind, cycle: order.cycle, seq: 0 }, 0);
  }

  async function run(job: PushAlertJob) {
    const outcome = await alerts.alert(job.orderId, job.kind, job.cycle, job.seq);
    if (outcome.result !== "done") return outcome;
    // Book the next re-alert first, so a failing send never stops the chain
    if (job.kind === "ready") {
      await schedule({ ...job, kind: "reminder", seq: 1 }, REALERT_EVERY_MS);
    } else if (job.kind === "reminder" && job.seq < MAX_REALERTS) {
      await schedule({ ...job, seq: job.seq + 1 }, REALERT_EVERY_MS);
    }
    if (outcome.retry > 0) throw new PushRetryLater(outcome.retry);
    return outcome;
  }

  return { onOutbox, run, verify: (subscriptionId: string) => alerts.verify(subscriptionId) };
}

export type PushJobs = ReturnType<typeof createPushJobs>;
