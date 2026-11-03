// Better Auth with magic links only (Blueprint §10): sessions live in our EU database via
// the Drizzle adapter. Customers never sign in; this is for staff and owners.
import { schema, type Database } from "@ordorago/db";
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

export const MAGIC_LINK_TTL_SECONDS = 5 * 60;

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
      // Better Auth skips these when NODE_ENV is "test". Set them explicitly so the checks
      // always run, in tests and wherever NODE_ENV might be misconfigured.
      disableOriginCheck: false,
      disableCSRFCheck: false,
    },
    plugins: [
      magicLink({
        expiresIn: MAGIC_LINK_TTL_SECONDS,
        // Only a hash reaches the database: a leaked table gives no usable links
        storeToken: "hashed",
        rateLimit: { window: 60, max: 5 },
        async sendMagicLink({ email, url }, ctx) {
          const locale = pickEmailLocale(ctx?.headers?.get("accept-language") ?? undefined);
          await mailer.sendMagicLink({ to: email, url, locale });
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
