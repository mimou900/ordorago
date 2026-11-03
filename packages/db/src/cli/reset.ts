// Entry point for `pnpm db:reset`.
import { existsSync } from "node:fs";
import { DEV_SEED, resetDatabase } from "../reset.ts";

const envFile = new URL("../../../../.env", import.meta.url);
if (!process.env.DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set. Copy .env.example to .env first.");
  process.exit(1);
}

try {
  await resetDatabase(url, process.env.NODE_ENV);
  console.log(`Database reset and seeded. Sign in as ${DEV_SEED.ownerEmail}.`);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
