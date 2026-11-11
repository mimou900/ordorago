// Environment, validated once at startup, like the API's: a bad value stops the worker with
// a message naming every problem.
import { z } from "zod";

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    DATABASE_URL: z.url(),
    REDIS_URL: z
      .url()
      .refine((u) => /^rediss?:\/\//.test(u), "REDIS_URL must be redis:// or rediss://"),
    /** How often the outbox reader looks for new rows when it found none. */
    OUTBOX_POLL_MS: z.coerce.number().int().min(50).max(10_000).default(500),
    /** Web push (Task 15): the API's key that sealed the subscriptions, 32 bytes base64url. */
    PUSH_ENCRYPTION_KEY: z
      .string()
      .refine((k) => Buffer.from(k, "base64url").length === 32, {
        message: "PUSH_ENCRYPTION_KEY must be 32 bytes in base64url",
      })
      .optional(),
    /** VAPID keys identify ORDORAGO to the push services (web-push generate-vapid-keys). */
    VAPID_PUBLIC_KEY: z.string().min(80).optional(),
    VAPID_PRIVATE_KEY: z.string().min(40).optional(),
    /** A contact for the push services: mailto: or https:. */
    VAPID_SUBJECT: z
      .string()
      .refine((s) => /^(mailto:|https:\/\/)/.test(s), {
        message: "VAPID_SUBJECT must start with mailto: or https://",
      })
      .optional(),
  })
  .superRefine((env, ctx) => {
    const set = [
      env.PUSH_ENCRYPTION_KEY,
      env.VAPID_PUBLIC_KEY,
      env.VAPID_PRIVATE_KEY,
      env.VAPID_SUBJECT,
    ].filter(Boolean).length;
    if (set > 0 && set < 4) {
      ctx.addIssue({
        code: "custom",
        message:
          "Web push needs all of PUSH_ENCRYPTION_KEY, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT, or none",
      });
    }
  })
  .transform(
    ({ PUSH_ENCRYPTION_KEY, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, ...rest }) => ({
      ...rest,
      push:
        PUSH_ENCRYPTION_KEY && VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT
          ? {
              encryptionKey: PUSH_ENCRYPTION_KEY,
              vapid: {
                publicKey: VAPID_PUBLIC_KEY,
                privateKey: VAPID_PRIVATE_KEY,
                subject: VAPID_SUBJECT,
              },
            }
          : null,
    }),
  );

export type Env = z.output<typeof schema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  // `KEY=` in a .env file means "not set", not "set to an empty string"
  const present = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ""));
  const result = schema.safeParse(present);
  if (!result.success) throw new Error(`Invalid environment:\n${z.prettifyError(result.error)}`);
  return result.data;
}
