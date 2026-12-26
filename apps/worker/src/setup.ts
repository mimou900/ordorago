// What the worker does with an outbox row and its jobs, put together from the settings: the
// same for the process that runs all the time (main.ts) and the Edge Function (apps/functions).
import { secretKey, type Database, type LiveBus } from "@ordorago/db";
import { DEFAULT_LIVE_PREFIX } from "@ordorago/shared/live";
import { apnsSender, type ApnsTransport } from "./apns.ts";
import type { Env } from "./env.ts";
import { createLivePublisher } from "./live.ts";
import type { Logger } from "./log.ts";
import type { Dispatch } from "./outbox.ts";
import { createPushAlerts, createPushJobs, webPushSender } from "./push.ts";
import { schedulePushAlert, schedulePushCard } from "./queue.ts";

export function setupWork(deps: {
  db: Database;
  live: LiveBus;
  env: Env;
  log: Logger;
  apnsTransport: ApnsTransport;
}) {
  const { db, live, env, log } = deps;

  // APNs for the App Clip (Task 20a): on only when its key is set
  const apns = env.apns ? apnsSender(env.apns, deps.apnsTransport) : null;
  if (!apns) log.warn("APNs is off: App Clip alerts are not sent (APNS_* not set)");

  // Web push (Task 15): on only when its keys are set
  const push = env.push
    ? createPushJobs(
        db,
        createPushAlerts(db, {
          key: secretKey(env.push.encryptionKey),
          send: webPushSender(env.push.vapid),
          apns: apns?.send ?? null,
          log,
        }),
        (job, delayMs) => schedulePushAlert(db, job, delayMs),
        (job, delayMs) => schedulePushCard(db, job, delayMs),
      )
    : null;
  if (!push) log.warn("web push is off: PUSH_ENCRYPTION_KEY and VAPID keys are not set");
  if (env.REVIEW_BRANCH_IDS.length > 0)
    log.info("review counter on", { branches: env.REVIEW_BRANCH_IDS.length });

  // Every outbox row updates open pages and staff screens (live updates), then queues its web
  // push alert as a job: the sending happens outside this transaction, so a slow push service
  // never holds up live updates. A failure throws, so the row is retried with its backoff.
  const publishLive = createLivePublisher(db, live, DEFAULT_LIVE_PREFIX);
  const dispatch: Dispatch = async (row) => {
    await publishLive(row);
    await push?.onOutbox(row);
    log.info("outbox", { outboxId: row.id, orderId: row.orderId, kind: row.kind });
  };

  return {
    dispatch,
    jobs: { log, push, reviewBranchIds: env.REVIEW_BRANCH_IDS },
    close: () => apns?.close(),
  };
}
