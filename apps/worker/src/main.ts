// Worker process: READY commits (BullMQ), the pending sweep, the outbox reader, web push
// alerts, the hourly purge of push endpoints, order expiry and the daily history clean-up.
import { existsSync } from "node:fs";
import { connect, secretKey } from "@ordorago/db";
import { DEFAULT_LIVE_PREFIX } from "@ordorago/shared/live";
import { Redis } from "ioredis";
import { parseEnv } from "./env.ts";
import { createOrdersWorker } from "./jobs.ts";
import { createLivePublisher } from "./live.ts";
import { createLogger, describeError } from "./log.ts";
import { startOutboxLoop, type Dispatch } from "./outbox.ts";
import { createPushAlerts, createPushJobs, webPushSender } from "./push.ts";
import { JOB, createOrdersQueue, schedulePushAlert } from "./queue.ts";

const envFile = new URL("../../../.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);
const env = parseEnv(process.env);
const log = createLogger();

const { db, close: closeDb } = connect(env.DATABASE_URL);
// BullMQ workers block on Redis, so commands must wait for a reconnect instead of failing
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
redis.on("error", (error) => log.error("redis", { error: describeError(error) }));

const queue = createOrdersQueue(redis);
await queue.upsertJobScheduler(JOB.sweepPending, { every: 10_000 }, { name: JOB.sweepPending });
// Rule 4: push endpoints go 24 h after the order closes; checked every hour
await queue.upsertJobScheduler(
  JOB.purgeEndpoints,
  { every: 60 * 60_000 },
  { name: JOB.purgeEndpoints },
);
// Rule 11: open orders close at their branch's auto-close time; checked every 5 minutes
await queue.upsertJobScheduler(JOB.expireOrders, { every: 5 * 60_000 }, { name: JOB.expireOrders });
// Blueprint §11: order history is kept 24 months; cleaned once a day
await queue.upsertJobScheduler(
  JOB.purgeEvents,
  { every: 24 * 60 * 60_000 },
  { name: JOB.purgeEvents },
);

// Web push (Task 15): on only when its keys are set
const push = env.push
  ? createPushJobs(
      db,
      createPushAlerts(db, {
        key: secretKey(env.push.encryptionKey),
        send: webPushSender(env.push.vapid),
        log,
      }),
      (job, delayMs) => schedulePushAlert(queue, job, delayMs),
    )
  : null;
if (!push) log.warn("web push is off: PUSH_ENCRYPTION_KEY and VAPID keys are not set");
const worker = createOrdersWorker(db, redis, { log, push });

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
  await worker.close();
  await queue.close();
  redis.disconnect();
  await closeDb();
  process.exit(0);
}
process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.once("SIGINT", () => void shutdown("SIGINT"));
