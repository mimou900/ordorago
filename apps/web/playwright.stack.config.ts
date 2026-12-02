// The end-to-end suite against the real stack (Task 19): the API, the worker, Postgres and
// Redis, and the production build of the web app. The other suite (playwright.config.ts)
// covers the three browser engines against a fake API; this one proves the pieces work
// together, so it runs in Chromium only.
//   pnpm --filter @ordorago/web test:e2e:stack   (needs `docker compose up -d`)
import { defineConfig, devices } from "@playwright/test";

const API_PORT = 4000;
const WEB_PORT = 3299;
const WEB_URL = `http://127.0.0.1:${WEB_PORT}`;
const API_URL = `http://127.0.0.1:${API_PORT}`;

export default defineConfig({
  testDir: "./e2e-stack",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  // One shared database: the tests run one after another
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: WEB_URL, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Pixel 7"] } }],
  webServer: [
    {
      command: "node e2e-stack/start-backend.mjs",
      url: `${API_URL}/health`,
      // The API must accept the web app's origin and build links to it
      env: { WEB_URL, PORT: String(API_PORT), OUTBOX_POLL_MS: "200" },
      timeout: 120_000,
      reuseExistingServer: false,
    },
    {
      command: `pnpm build && pnpm exec next start --port ${WEB_PORT} --hostname 127.0.0.1`,
      url: `${WEB_URL}/sign-in`,
      env: { API_URL },
      timeout: 300_000,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
