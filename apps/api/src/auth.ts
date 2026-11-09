// Better Auth with magic links only (Blueprint §10): sessions live in our EU database via
// the Drizzle adapter. Customers never sign in; this is for staff and owners.
import { createHash } from "node:crypto";
import { schema, type Database } from "@ordorago/db";
import { MAGIC_LINK_TTL_MINUTES } from "@ordorago/shared/auth";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { magicLink } from "better-auth/plugins/magic-link";
import type { Env } from "./env.ts";
import { pickEmailLocale, type Mailer } from "./mailer.ts";

/**
 * Better Auth reads the client IP (for its rate limits) from this header only. The API sets
 * it from Fastify's own view of the connection and drops any copy a client sends, so a
 * forged X-Forwarded-For cannot reset the limits.
 */
export const CLIENT_IP_HEADER = "x-ordorago-client-ip";

/** Long enough to find the email on another device; still single-use. */
export const MAGIC_LINK_TTL_SECONDS = MAGIC_LINK_TTL_MINUTES * 60;

/** The emailed link opens this confirmation page (see magic-link-confirm.ts). */
export const CONFIRM_PATH = "/v1/auth/magic-link/confirm";

/** How tokens are stored: SHA-256, base64url. Only this hash reaches the database. */
export const hashMagicLinkToken = async (token: string) =>
  createHash("sha256").update(token).digest("base64url");

/**
 * Turns Better Auth's verify URL into our confirmation-page URL, keeping its query, and adds
 * the sign-in language: the web app's language cookie never reaches the API's host.
 */
export function toConfirmUrl(verifyUrl: string, lang: string): string {
  const url = new URL(verifyUrl);
  url.pathname = CONFIRM_PATH;
  url.searchParams.set("lang", lang);
  return url.toString();
}

export function createAuth(options: { env: Env; db: Database; mailer: Mailer }) {
  const { env, db, mailer } = options;
  return betterAuth({
    appName: "ORDORAGO",
    baseURL: env.BETTER_AUTH_URL,
    basePath: "/v1/auth",
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.WEB_URL],
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    emailAndPassword: { enabled: false },
    rateLimit: { enabled: true, storage: "memory", window: 60, max: 100 },
    advanced: {
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
      useSecureCookies: env.BETTER_AUTH_URL.startsWith("https://"),
      // Staging and production: the web app (staging.example.com) reads the cookie the API
      // (api.staging.example.com) sets, so its server can forward it. Still HttpOnly and Lax.
      ...(env.COOKIE_DOMAIN
        ? { crossSubDomainCookies: { enabled: true, domain: env.COOKIE_DOMAIN } }
        : {}),
      // Better Auth skips these when NODE_ENV is "test". Set them explicitly so the checks
      // always run, in tests and wherever NODE_ENV might be misconfigured.
      disableOriginCheck: false,
      disableCSRFCheck: false,
    },
    plugins: [
      magicLink({
        expiresIn: MAGIC_LINK_TTL_SECONDS,
        // Only a hash reaches the database: a leaked table gives no usable links
        storeToken: { type: "custom-hasher", hash: hashMagicLinkToken },
        rateLimit: { window: 60, max: 5 },
        async sendMagicLink({ email, url }, ctx) {
          const locale = pickEmailLocale(ctx?.headers?.get("accept-language") ?? undefined);
          // Email the confirmation page, never the one-step verify URL
          await mailer.sendMagicLink({
            to: email,
            url: toConfirmUrl(url, locale),
            locale,
            validMinutes: MAGIC_LINK_TTL_SECONDS / 60,
          });
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
