// Environment, validated once at startup. A bad or missing value stops the process with a
// message naming every problem, instead of failing later on the first request.
import { z } from "zod";

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    HOST: z.string().default("127.0.0.1"),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    DATABASE_URL: z.url(),
    /** Queues (the READY commit job) live in Redis. */
    REDIS_URL: z
      .url()
      .refine((u) => /^rediss?:\/\//.test(u), "REDIS_URL must be redis:// or rediss://"),
    /** Signs sessions. At least 32 characters of randomness. */
    BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
    /** Public URL of this API, where Better Auth serves sign-in and sessions. */
    BETTER_AUTH_URL: z.url(),
    /** The web app's origin: the only origin allowed to call the API with cookies. */
    WEB_URL: z.url(),
    /**
     * Shares the sign-in cookie between the web app and the API when they sit on sibling
     * subdomains (staging.example.com and api.staging.example.com). Leave unset when both
     * run on one host, as in local development.
     */
    COOKIE_DOMAIN: z
      .string()
      .transform((d) => d.toLowerCase())
      .refine(
        (d) => d === "localhost" || /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(d),
        "COOKIE_DOMAIN must be a bare domain such as staging.example.com",
      )
      .optional(),
    /**
     * Encrypts web push subscriptions before they reach the database (rule 4): 32 random
     * bytes in base64url. Without it web push is off. The worker needs the same key.
     */
    PUSH_ENCRYPTION_KEY: z
      .string()
      .refine((k) => Buffer.from(k, "base64url").length === 32, {
        message: "PUSH_ENCRYPTION_KEY must be 32 bytes in base64url",
      })
      .optional(),
    RESEND_API_KEY: z.string().min(1).optional(),
    EMAIL_FROM: z.string().min(3).optional(),
    /** Where ORDORAGO hears about new restaurants to check (decision 49). Optional. */
    REVIEW_NOTIFY_EMAIL: z.email().optional(),
    /**
     * Who may open our admin page (decision 65): email addresses, separated by commas. The
     * person signs in with a code sent to that address. Without it the page does not exist.
     */
    ADMIN_EMAILS: z
      .string()
      .transform((v) =>
        v
          .split(",")
          .map((e) => e.trim().toLowerCase())
          .filter(Boolean),
      )
      .pipe(z.array(z.email()))
      .default([]),
    /**
     * Card payments (decision 71). Both set: owners can add a card. Both empty: they can choose
     * a plan, and nothing is ever charged.
     */
    STRIPE_SECRET_KEY: z
      .string()
      .regex(/^(sk|rk)_(test|live)_\w+$/, "STRIPE_SECRET_KEY must be a Stripe secret key")
      .optional(),
    STRIPE_WEBHOOK_SECRET: z
      .string()
      .regex(/^whsec_/, "STRIPE_WEBHOOK_SECRET must start with whsec_")
      .optional(),
    /** Real money needs its own yes: a live key alone is refused. */
    STRIPE_LIVE: z.literal("true").optional(),
    /** Only for tests: another address for Stripe. */
    STRIPE_API_URL: z.url().default("https://api.stripe.com"),
    /**
     * How many proxy hops to trust for the client IP (rate limits). Off unless the API runs
     * behind a known proxy; otherwise a client could fake its IP with X-Forwarded-For.
     */
    TRUST_PROXY: z
      .union([z.literal("false"), z.coerce.number().int().min(1).max(5)])
      .default("false")
      .transform((v) => (v === "false" ? false : v)),
  })
  .superRefine((env, ctx) => {
    // A public (https) API must email links even if NODE_ENV was forgotten: the fallback
    // mailer prints live sign-in links to the log, which is only acceptable on localhost.
    const isPublic = env.BETTER_AUTH_URL.startsWith("https://");
    if (isPublic && env.NODE_ENV !== "production" && (!env.RESEND_API_KEY || !env.EMAIL_FROM)) {
      ctx.addIssue({
        code: "custom",
        message: "RESEND_API_KEY and EMAIL_FROM are required when BETTER_AUTH_URL is https",
      });
    }
    if (env.COOKIE_DOMAIN) {
      const domain = env.COOKIE_DOMAIN;
      const under = (url: string) => {
        const host = new URL(url).hostname;
        return host === domain || host.endsWith(`.${domain}`);
      };
      // Exactly the web app's host, with the API on a subdomain of it: a parent domain would
      // also hand the session to every other host under it (www, other environments)
      if (new URL(env.WEB_URL).hostname !== domain || !under(env.BETTER_AUTH_URL)) {
        ctx.addIssue({
          code: "custom",
          message:
            "COOKIE_DOMAIN must be WEB_URL's host, with BETTER_AUTH_URL on it or a subdomain of it",
        });
      }
    }
    if (Boolean(env.STRIPE_SECRET_KEY) !== Boolean(env.STRIPE_WEBHOOK_SECRET)) {
      ctx.addIssue({
        code: "custom",
        message: "STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET go together: set both or neither",
      });
    }
    if (env.STRIPE_SECRET_KEY?.includes("_live_") && !env.STRIPE_LIVE) {
      ctx.addIssue({
        code: "custom",
        message: "A live Stripe key takes real money: it also needs STRIPE_LIVE=true",
      });
    }
    if (env.NODE_ENV !== "production") return;
    if (env.STRIPE_API_URL !== "https://api.stripe.com") {
      ctx.addIssue({ code: "custom", message: "STRIPE_API_URL is only for tests" });
    }
    if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
      ctx.addIssue({
        code: "custom",
        message: "RESEND_API_KEY and EMAIL_FROM are required in production",
      });
    }
    for (const key of ["BETTER_AUTH_URL", "WEB_URL"] as const) {
      if (!env[key].startsWith("https://")) {
        ctx.addIssue({ code: "custom", message: `${key} must use https in production` });
      }
    }
  });

export type Env = z.output<typeof schema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  // `KEY=` in a .env file means "not set", not "set to an empty string"
  const present = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ""));
  const result = schema.safeParse(present);
  if (!result.success) throw new Error(`Invalid environment:\n${z.prettifyError(result.error)}`);
  return result.data;
}
