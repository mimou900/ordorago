// The worker as an Edge Function. The database calls it (supabase/schedule.sql) the moment
// something is due; it answers at once and works until nothing is due any more.
import { fetchTransport } from "@ordorago/worker/apns";
import { parseEnv } from "@ordorago/worker/env";
import { createLogger, describeError } from "@ordorago/worker/log";
import { JOB, REPEAT_EVERY, scheduleRepeatingJobs } from "@ordorago/worker/queue";
import { setupWork } from "@ordorago/worker/setup";
import { createTurn } from "@ordorago/worker/tick";
import {
  databaseUrls,
  edge,
  openDatabase,
  sameSecret,
  secretSetting,
  settingsFor,
} from "./edge.ts";

/**
 * The two frequent checks run once a minute here: each run is a call, and calls are what the
 * plan counts. A READY never waits for them; they are the safety net and Apple's review counter.
 */
const EVERY = {
  ...REPEAT_EVERY,
  [JOB.sweepPending]: 60_000,
  [JOB.reviewCounter]: 60_000,
};

const log = createLogger((line) => console.log(line.trimEnd()));

async function start() {
  const urls = databaseUrls(process.env);
  const env = parseEnv(settingsFor(process.env, urls.pooled));
  const { db, live } = openDatabase(urls, 6);
  await scheduleRepeatingJobs(db, EVERY);
  const work = setupWork({ db, live, env, log, apnsTransport: fetchTransport() });
  return createTurn(db, { ...work.jobs, dispatch: work.dispatch, every: EVERY });
}

let ready: ReturnType<typeof start> | null = null;

async function work() {
  ready ??= start();
  try {
    await (
      await ready
    )();
  } catch (error) {
    ready = null;
    log.error("turn failed", { error: describeError(error).split("\n")[0] ?? "" });
  }
}

const secret = secretSetting(process.env, "JOBS_SECRET");

edge.Deno.serve((request) => {
  if (request.method !== "POST" || !sameSecret(request.headers.get("x-ordorago-jobs"), secret))
    return new Response(null, { status: 404 });
  edge.EdgeRuntime.waitUntil(work());
  return new Response(null, { status: 202 });
});
