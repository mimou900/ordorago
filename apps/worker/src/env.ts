// Environment, validated once at startup, like the API's: a bad value stops the worker with
// a message naming every problem.
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.url(),
  REDIS_URL: z
    .url()
    .refine((u) => /^rediss?:\/\//.test(u), "REDIS_URL must be redis:// or rediss://"),
  /** How often the outbox reader looks for new rows when it found none. */
  OUTBOX_POLL_MS: z.coerce.number().int().min(50).max(10_000).default(500),
});

export type Env = z.output<typeof schema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  // `KEY=` in a .env file means "not set", not "set to an empty string"
  const present = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ""));
  const result = schema.safeParse(present);
  if (!result.success) throw new Error(`Invalid environment:\n${z.prettifyError(result.error)}`);
  return result.data;
}
