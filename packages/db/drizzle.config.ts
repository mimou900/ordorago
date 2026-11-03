import { existsSync } from "node:fs";
import { defineConfig } from "drizzle-kit";

// Local runs read the repo's .env; CI sets DATABASE_URL directly.
const envFile = new URL("../../.env", import.meta.url);
if (!process.env.DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./migrations",
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
  strict: true,
  verbose: true,
});
