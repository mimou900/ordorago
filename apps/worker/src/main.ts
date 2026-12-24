// Worker process: READY commits, the pending sweep, the outbox reader, web push
// alerts (and APNs for the App Clip), the hourly purge of push endpoints, order expiry and the daily history clean-up.
import { existsSync } from "node:fs";
import { connect, secretKey } from "@ordorago/db";
import { DEFAULT_LIVE_PREFIX } from "@ordorago/shared/live";
import { Redis } from "ioredis";
import { apnsSender } from "./apns.ts";
import { parseEnv } from "./env.ts";
import { createOrdersWorker } from "./jobs.ts";
import { createLivePublisher } from "./live.ts";
import { createLogger, describeError } from "./log.ts";
import { startOutboxLoop, type Dispatch } from "./outbox.ts";
import { createPushAlerts, createPushJobs, webPushSender } from "./push.ts";
import { schedulePushAlert, schedulePushCard, scheduleRepeatingJobs } from "./queue.ts";

const envFile = new URL("../../../.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);
const env = parseEnv(process.env);
const log = createLogger();

const { db, close: closeDb } = connect(env.DATABASE_URL);
// Live updates; commands wait for a reconnect instead of failing
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
redis.on("error", (error) => log.error("redis", { error: describeError(error) }));

// The sweep, the purge of push endpoints, order expiry and the history clean-up
await scheduleRepeatingJobs(db);

// APNs for the App Clip (Task 20a): on only when its key is set
const apns = env.apns ? apnsSender(env.apns) : null;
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
const worker = createOrdersWorker(db, {
  log,
  push,
  reviewBranchIds: env.REVIEW_BRANCH_IDS,
});
if (env.REVIEW_BRANCH_IDS.length > 0)
  log.info("review counter on", { branches: env.REVIEW_BRANCH_IDS.length });

// Every outbox row updates open pages and staff screens (live updates), then queues its web
// push alert as a job: the sending happens outside this transaction, so a slow push service
// never holds up live updates. A failure throws, so the row is retried with its backoff.
const publishLive = createLivePublisher(db, redis, DEFAULT_LIVE_PREFIX);
const dispatch: Dispatch = async (row) => {
  await publishLive(row);
  await push?.onOutbox(row);
  log.info("outbox", { outboxId: row.id, orderId: row.orderId, kind: row.kind });
};
const outbox = startOutboxLoop(db, dispatch, { pollMs: env.OUTBOX_POLL_MS, log });

log.info("worker started");

async function shutdown(signal: string) {
  log.info("worker stopping", { signal });
  await outbox.stop();
  // The server is stopped after 30 seconds; a job cut off is taken again when its lock ends
  await Promise.race([worker.close(), new Promise((done) => setTimeout(done, 20_000))]);
  apns?.close();
  redis.disconnect();
  await closeDb();
  process.exit(0);
}
process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.once("SIGINT", () => void shutdown("SIGINT"));
