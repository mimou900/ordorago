// Process entry point: load configuration, connect, listen, shut down cleanly.
import { existsSync } from "node:fs";
import { connect } from "@ordorago/db";
import { createOrdersQueue } from "@ordorago/worker/queue";
import { Redis } from "ioredis";
import { buildApp } from "./app.ts";
import { parseEnv } from "./env.ts";
import { loggerOptions } from "./logging.ts";

const envFile = new URL("../../../.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const env = parseEnv(process.env);
const { db, close } = connect(env.DATABASE_URL);
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
const queue = createOrdersQueue(redis);
const app = await buildApp({
  env,
  db,
  queue,
  redis,
  logger: loggerOptions(env.NODE_ENV === "production" ? "info" : "debug"),
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await app.close();
    await queue.close();
    redis.disconnect();
    await close();
    process.exit(0);
  });
}

await app.listen({ host: env.HOST, port: env.PORT });
