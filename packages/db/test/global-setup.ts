// Creates a throwaway database for the test run, applies every migration from zero, and
// drops it at the end. Needs DATABASE_URL (from the repo's .env locally, set by CI).
import { existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

export default async function setup(project: TestProject) {
  const envFile = new URL("../../../.env", import.meta.url);
  if (!process.env.DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);
  const baseUrl = process.env.DATABASE_URL;
  if (!baseUrl) {
    throw new Error(
      "DATABASE_URL is not set. Copy .env.example to .env and run `docker compose up -d`.",
    );
  }

  const name = `ordorago_test_${randomBytes(6).toString("hex")}`;
  const admin = postgres(baseUrl, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database ${name}`);

  const testUrl = new URL(baseUrl);
  testUrl.pathname = `/${name}`;
  const client = postgres(testUrl.toString(), { max: 1, onnotice: () => {} });
  await migrate(drizzle(client), {
    migrationsFolder: new URL("../migrations", import.meta.url).pathname.replace(/^\/(\w:)/, "$1"),
  });
  await client.end();

  project.provide("databaseUrl", testUrl.toString());

  return async () => {
    await admin.unsafe(`drop database if exists ${name} with (force)`);
    await admin.end();
  };
}
