// Better Auth with a 6-digit code sent by email (Blueprint §10): sessions live in our EU
// database via the Drizzle adapter. Customers never sign in; this is for staff and owners.
import { createHmac } from "node:crypto";
import { schema, type Database } from "@ordorago/db";
import {
  SIGN_IN_CODE_ATTEMPTS,
  SIGN_IN_CODE_LENGTH,
  SIGN_IN_CODE_TTL_MINUTES,
} from "@ordorago/shared/auth";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { emailOTP } from "better-auth/plugins/email-otp";
import type { Env } from "./env.ts";
import { pickEmailLocale, type Mailer } from "./mailer.ts";

/**
 * Better Auth reads the client IP (for its rate limits) from this header only. The API sets
 * it from Fastify's own view of the connection and drops any copy a client sends, so a
 * forged X-Forwarded-For cannot reset the limits.
 */
export const CLIENT_IP_HEADER = "x-ordorago-client-ip";

export const SIGN_IN_CODE_TTL_SECONDS = SIGN_IN_CODE_TTL_MINUTES * 60;

/**
 * How codes are stored: HMAC-SHA256 under the server secret, base64url. A plain hash of a
 * 6-digit code is reversed in a moment; without the secret a leaked table gives nothing.
 */
export const codeHasher = (secret: string) => async (code: string) =>
  createHmac("sha256", secret).update(`sign-in-code:${code}`).digest("base64url");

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
    // By default every sign-in deletes everybody's expired codes, and an owner whose code just
    // ran out would hear "wrong code" instead of "expired". The worker deletes them hourly.
    verification: { disableCleanup: true },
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
      emailOTP({
        otpLength: SIGN_IN_CODE_LENGTH,
        expiresIn: SIGN_IN_CODE_TTL_SECONDS,
        allowedAttempts: SIGN_IN_CODE_ATTEMPTS,
        // Only an HMAC reaches the database (see codeHasher). Hashed codes cannot be resent,
        // so each request gets a fresh code and the previous one stops working.
        storeOTP: { hash: codeHasher(env.BETTER_AUTH_SECRET) },
        resendStrategy: "rotate",
        // Per IP, on both sending and checking codes. Per-address limits are in app.ts.
        rateLimit: { window: 60, max: 5 },
        async sendVerificationOTP({ email, otp, type }, ctx) {
          // app.ts only lets "sign-in" through; anything else is never emailed
          if (type !== "sign-in") return;
          const locale = pickEmailLocale(ctx?.headers?.get("accept-language") ?? undefined);
          await mailer.sendSignInCode({
            to: email,
            code: otp,
            locale,
            validMinutes: SIGN_IN_CODE_TTL_MINUTES,
          });
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
