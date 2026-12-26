import { existsSync } from "node:fs";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { originRedirects, originsFrom } from "./src/lib/origins";

// Local runs read the repo's .env (one file for every app); deployments set real env vars
const envFile = new URL("../../.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const apiUrl = process.env.API_URL ?? "http://localhost:4000";
// A hosted build (Vercel sets VERCEL=1) must know its API: falling back to localhost would
// ship a site that cannot load a single order
if (process.env.VERCEL && !apiUrl.startsWith("https://")) {
  throw new Error("API_URL must be set to the API's https address in the Vercel project");
}

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Shared package ships TypeScript source
  transpilePackages: ["@ordorago/shared"],
  env: {
    NEXT_PUBLIC_API_URL: apiUrl,
  },
  // The website and the app on two addresses, when set (src/lib/origins.ts)
  async redirects() {
    return originRedirects(originsFrom(process.env));
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      ...["/r/:path*", "/owner/:path*"].map((source) => ({
        // "Only inside my restaurant" (decision 72): the customer's phone is asked, and the
        // owner's once to save the place. The later header wins
        source,
        headers: [
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
        ],
      })),
      {
        // iPhone lab (decision 35): audio segments of the pager stream. iOS checks the type
        // (nosniff is on), and a .ts name would be mistaken for TypeScript in the repo
        source: "/lab/:name.m2t",
        headers: [{ key: "Content-Type", value: "video/mp2t" }],
      },
    ];
  },
};

export default withNextIntl(config);
