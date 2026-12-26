// Worker process, for development and tests: READY commits, the pending sweep, the outbox
// reader, web push alerts (and APNs for the App Clip), the hourly purge of push endpoints,
// order expiry and the daily history clean-up. The live service does the same work in turns
// (tick.ts), in an Edge Function.
import { existsSync } from "node:fs";
import { connect } from "@ordorago/db";
import { http2Transport } from "./apns-http2.ts";
import { parseEnv } from "./env.ts";
import { createOrdersWorker } from "./jobs.ts";
import { createLogger } from "./log.ts";
import { startOutboxLoop } from "./outbox.ts";
import { scheduleRepeatingJobs } from "./queue.ts";
import { setupWork } from "./setup.ts";

const envFile = new URL("../../../.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);
const env = parseEnv(process.env);
const log = createLogger();

const { db, live, close: closeDb } = connect(env.DATABASE_URL);

// The sweep, the purge of push endpoints, order expiry and the history clean-up
await scheduleRepeatingJobs(db);

const work = setupWork({ db, live, env, log, apnsTransport: http2Transport() });
const worker = createOrdersWorker(db, work.jobs);
const outbox = startOutboxLoop(db, work.dispatch, { pollMs: env.OUTBOX_POLL_MS, log });

log.info("worker started");

async function shutdown(signal: string) {
  log.info("worker stopping", { signal });
  await outbox.stop();
  // The server is stopped after 30 seconds; a job cut off is taken again when its lock ends
  await Promise.race([worker.close(), new Promise((done) => setTimeout(done, 20_000))]);
  work.close();
  await closeDb();
  process.exit(0);
}
process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.once("SIGINT", () => void shutdown("SIGINT"));
