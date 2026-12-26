// Browser tests (decision 35): the customer page in the three engines behind every common
// browser. Chromium covers Chrome, Brave, Edge, Opera and Samsung Internet; WebKit covers
// Safari and every browser on iPhone; Firefox is the third. Each runs as a phone.
//   pnpm --filter @ordorago/web test:e2e     (first time: npx playwright install)
import { defineConfig, devices } from "@playwright/test";

const API_PORT = 4199;
const WEB_PORT = 3199;
const API_URL = `http://127.0.0.1:${API_PORT}`;

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium (Chrome, Brave, Edge, Samsung)", use: { ...devices["Pixel 7"] } },
    { name: "webkit (Safari, all iPhone browsers)", use: { ...devices["iPhone 15"] } },
    {
      name: "firefox",
      use: { browserName: "firefox", viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: [
    {
      command: "node e2e/fake-api.ts",
      url: `${API_URL}/v1/public/branches/e2etest1`,
      env: { FAKE_API_PORT: String(API_PORT) },
      reuseExistingServer: !process.env.CI,
    },
    {
      // A production build, as staging serves it, pointed at the fake API
      command: `pnpm build && pnpm exec next start --port ${WEB_PORT} --hostname 127.0.0.1`,
      url: `http://127.0.0.1:${WEB_PORT}/sign-in`,
      // A public key generated for these tests only (its private half was never kept)
      env: {
        API_URL,
        ADDRESS_SEARCH_URL: `${API_URL}/photon/api/`,
        VAPID_PUBLIC_KEY:
          "BC7mBQII_pTXYNYSjxjFjsubrYBxeHEfB2iWlDGLmAVRlGnwyrui34IKKyc0kJzwAxWcrufs3MW0gvWNASaEBsY",
      },
      timeout: 240_000,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
