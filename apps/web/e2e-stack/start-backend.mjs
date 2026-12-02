// Starts the real backend for the end-to-end suite (Task 19): seeds the local database
// (db:seed-e2e refuses anything that isn't local), then runs the API and the worker until
// Playwright stops this process. Settings come from the environment (CI) or the repo's .env.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const envFile = new URL("../../../.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const seed = spawnSync(process.execPath, ["packages/db/src/cli/seed-e2e.ts"], {
  cwd: root,
  stdio: "inherit",
});
if (seed.status !== 0) process.exit(seed.status ?? 1);

const children = ["apps/worker/src/main.ts", "apps/api/src/server.ts"].map((entry) =>
  spawn(process.execPath, [entry], { cwd: root, stdio: "inherit", env: process.env }),
);
const stop = () => {
  for (const child of children) child.kill();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
for (const child of children) {
  child.on("exit", (code) => {
    // One of them stopped by itself: the suite can't run without it
    if (code !== null && code !== 0) {
      console.error(`backend process exited with ${code}`);
      stop();
    }
  });
}
