// Process entry point: load configuration, connect, listen, shut down cleanly.
import { existsSync } from "node:fs";
import { connect } from "@ordorago/db";
import { buildApp } from "./app.ts";
import { parseEnv } from "./env.ts";
import { loggerOptions } from "./logging.ts";

const envFile = new URL("../../../.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const env = parseEnv(process.env);
const { db, live, close } = connect(env.DATABASE_URL);
const app = await buildApp({
  env,
  db,
  bus: live,
  logger: loggerOptions(env.NODE_ENV === "production" ? "info" : "debug"),
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await app.close();
    await close();
    process.exit(0);
  });
}

await app.listen({ host: env.HOST, port: env.PORT });
