// Environment, validated once at startup, like the API's: a bad value stops the worker with
// a message naming every problem.
import { createPrivateKey } from "node:crypto";
import { APP_BUNDLE_ID, APP_CLIP_BUNDLE_ID } from "@ordorago/shared/apple";
import { z } from "zod";

/** The same curve: Node's name for it, and the one Supabase's runtime gives. */
const P256 = new Set(["prime256v1", "p256"]);

/** The .p8 file, base64 on one line, decoded to PEM if it holds a P-256 private key. */
function p8(value: string): string | null {
  const pem = Buffer.from(value, "base64").toString("utf8");
  try {
    const key = createPrivateKey(pem);
    return key.asymmetricKeyType === "ec" && P256.has(key.asymmetricKeyDetails?.namedCurve ?? "")
      ? pem
      : null;
  } catch {
    return null;
  }
}

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    DATABASE_URL: z.url(),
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
    /** APNs for the App Clip (Task 20a): the key's ID from the Apple Developer site. */
    APNS_KEY_ID: z
      .string()
      .regex(/^[A-Z0-9]{10}$/, "APNS_KEY_ID must be the key's 10-character ID")
      .optional(),
    APNS_TEAM_ID: z
      .string()
      .regex(/^[A-Z0-9]{10}$/, "APNS_TEAM_ID must be the 10-character Team ID")
      .optional(),
    /** The .p8 key file, base64-encoded on one line (`base64 -w0 AuthKey_XXXX.p8`). */
    APNS_PRIVATE_KEY: z
      .string()
      .refine((v) => p8(v) !== null, {
        message: "APNS_PRIVATE_KEY must be the .p8 file (a P-256 key) in base64",
      })
      .optional(),
    /** The App Clip's bundle ID; it goes into a request header, so nothing else is accepted. */
    APNS_TOPIC: z
      .string()
      .regex(/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/, "APNS_TOPIC must be a bundle ID")
      .default(APP_CLIP_BUNDLE_ID),
    /** The full app's bundle ID (Task 21a); the same rule as APNS_TOPIC. */
    APNS_APP_TOPIC: z
      .string()
      .regex(/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/, "APNS_APP_TOPIC must be a bundle ID")
      .default(APP_BUNDLE_ID),
    /**
     * The App Store review counter (decision 51): branch IDs, comma-separated, whose orders
     * go READY on their own a minute after they were placed. Empty everywhere else.
     */
    REVIEW_BRANCH_IDS: z
      .string()
      .default("")
      .transform((v) =>
        v
          .split(",")
          .map((id) => id.trim())
          .filter(Boolean),
      )
      .pipe(
        z.array(
          z.uuid({ message: "REVIEW_BRANCH_IDS must be branch IDs (UUIDs), comma-separated" }),
        ),
      ),
    /** Production unless a build run from Xcode needs the sandbox. */
    APNS_URL: z
      .enum(["https://api.push.apple.com", "https://api.sandbox.push.apple.com"], {
        message: "APNS_URL must be Apple's production or sandbox service",
      })
      .default("https://api.push.apple.com"),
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
    const apns = [env.APNS_KEY_ID, env.APNS_TEAM_ID, env.APNS_PRIVATE_KEY].filter(Boolean).length;
    if (apns > 0 && apns < 3) {
      ctx.addIssue({
        code: "custom",
        message: "APNs needs all of APNS_KEY_ID, APNS_TEAM_ID and APNS_PRIVATE_KEY, or none",
      });
    }
    if (apns === 3 && !env.PUSH_ENCRYPTION_KEY) {
      ctx.addIssue({
        code: "custom",
        message: "APNs needs PUSH_ENCRYPTION_KEY: it opens the App Clip tokens the API sealed",
      });
    }
  })
  .transform(
    ({
      PUSH_ENCRYPTION_KEY,
      VAPID_PUBLIC_KEY,
      VAPID_PRIVATE_KEY,
      VAPID_SUBJECT,
      APNS_KEY_ID,
      APNS_TEAM_ID,
      APNS_PRIVATE_KEY,
      APNS_TOPIC,
      APNS_APP_TOPIC,
      APNS_URL,
      ...rest
    }) => ({
      ...rest,
      apns:
        APNS_KEY_ID && APNS_TEAM_ID && APNS_PRIVATE_KEY
          ? {
              keyId: APNS_KEY_ID,
              teamId: APNS_TEAM_ID,
              privateKey: p8(APNS_PRIVATE_KEY) as string,
              topic: APNS_TOPIC,
              appTopic: APNS_APP_TOPIC,
              url: APNS_URL,
            }
          : null,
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
