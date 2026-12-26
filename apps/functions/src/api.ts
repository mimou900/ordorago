// The API as an Edge Function. Built once per running copy, on its first request.
import { buildApp } from "@ordorago/api/app";
import { parseEnv } from "@ordorago/api/env";
import { loggerOptions } from "@ordorago/api/logging";
import { databaseUrls, edge, openDatabase, secretSetting, settingsFor } from "./edge.ts";
import { createHandler, createStreams } from "./serve.ts";

/** A copy is stopped after 150 seconds, and Vercel holds a connection for 120: end before. */
const MAX_STREAM_MS = 100_000;
/** The page then connects again almost at once, and gets the current state first. */
const RETRY_MS = 500;

async function start() {
  const urls = databaseUrls(process.env);
  const env = parseEnv(settingsFor(process.env, urls.pooled));
  const { db, live } = openDatabase(urls, 10);
  const streams = createStreams();
  const app = await buildApp({
    env,
    db,
    bus: live,
    live: { maxStreamMs: MAX_STREAM_MS, retryMs: RETRY_MS, handOver: streams.handOver },
    logger: {
      ...loggerOptions("info"),
      stream: { write: (line: string) => console.log(line.trimEnd()) },
    },
  });
  await app.ready();
  return createHandler(app, {
    proxySecret: secretSetting(process.env, "PROXY_SECRET"),
    basePath: "/api",
    streams,
  });
}

let ready: ReturnType<typeof start> | null = null;

edge.Deno.serve(async (request) => {
  ready ??= start();
  try {
    return await (
      await ready
    )(request);
  } catch (error) {
    // A start that failed is tried again; nothing about it goes to the visitor
    ready = null;
    console.error(error instanceof Error ? error.message : "could not start");
    return Response.json(
      { code: "internal_error", message: "Something went wrong. Please try again." },
      { status: 500 },
    );
  }
});
