// Checks that the local Postgres from docker-compose.yml is reachable at the URL
// in .env. Usage: pnpm services:check (from the repo root).
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { probePostgres, type ProbeResult } from "./probes.ts";

const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const checks: { name: string; variable: string; run: (url: URL) => Promise<ProbeResult> }[] = [
  { name: "Postgres", variable: "DATABASE_URL", run: probePostgres },
];

let failed = false;
for (const check of checks) {
  const raw = process.env[check.variable];
  if (!raw) {
    console.error(`✗ ${check.name}: ${check.variable} is not set (copy .env.example to .env)`);
    failed = true;
    continue;
  }
  const url = new URL(raw);
  const result = await check.run(url);
  // Print host and port only, never credentials
  const where = `${url.hostname}:${url.port || "default port"}`;
  if (result.ok) {
    console.log(`✓ ${check.name} answering at ${where}`);
  } else {
    console.error(`✗ ${check.name} at ${where}: ${result.reason}`);
    failed = true;
  }
}

if (failed) {
  console.error("Start the services with: docker compose up -d");
  process.exit(1);
}
