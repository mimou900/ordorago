// Worker process: READY commits (BullMQ), the pending sweep and the outbox reader.
import { existsSync } from "node:fs";
import { connect } from "@ordorago/db";
import { DEFAULT_LIVE_PREFIX } from "@ordorago/shared/live";
import { Redis } from "ioredis";
import { parseEnv } from "./env.ts";
import { createOrdersWorker } from "./jobs.ts";
import { createLivePublisher } from "./live.ts";
import { createLogger, describeError } from "./log.ts";
import { startOutboxLoop, type Dispatch } from "./outbox.ts";
import { JOB, createOrdersQueue } from "./queue.ts";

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
const worker = createOrdersWorker(db, redis, { log });

// Every outbox row updates open pages and staff screens (live updates). Alerts plug in here
// in Task 15. A failing publish throws, so the row is retried with its backoff.
const publishLive = createLivePublisher(db, redis, DEFAULT_LIVE_PREFIX);
const dispatch: Dispatch = async (row) => {
  await publishLive(row);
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
