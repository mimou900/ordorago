// Web push (Task 15, decisions 35 and 36): what a browser subscription must look like, what
// a push message carries, and its text in the customer's language. Shared by the API (which
// stores subscriptions), the worker (which sends) and the tests.
import { z } from "zod";
import { isLocale, type Locale } from "./locales.ts";

/** Decision 35: after READY, the alert repeats until "I'm coming", like the page's alarm. */
export const REALERT_EVERY_MS = 30_000;
/** At most this many re-alerts per READY cycle (5 minutes), then the screen and staff take over. */
export const MAX_REALERTS = 10;

/**
 * The push services browsers use. The server sends to the endpoint a browser hands it, so
 * anything else is refused: otherwise a caller could make the server send requests anywhere.
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/, // Chrome, Edge, Brave, Samsung Internet, Opera
  /^android\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/, // Firefox
  /^web\.push\.apple\.com$/, // Safari (Home Screen web apps)
  /^[a-z0-9-]+\.notify\.windows\.com$/, // Edge on Windows
];

export function isPushEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      // Only the exact canonical form a browser sends, with no fragment: spelling variants
      // of one endpoint (case, :443, "#…", "./") would otherwise get different hashes and
      // slip past the per-endpoint limit (security review)
      url.href === value &&
      url.hash === "" &&
      url.protocol === "https:" &&
      url.port === "" &&
      url.username === "" &&
      url.password === "" &&
      PUSH_HOSTS.some((host) => host.test(url.hostname))
    );
  } catch {
    return false;
  }
}

const base64url = (min: number, max: number) =>
  z
    .string()
    .min(min)
    .max(max)
    .regex(/^[A-Za-z0-9_-]+=*$/);

/** base64url to bytes, in Node and in browsers alike. */
function decode(text: string): Uint8Array {
  const b64 = text.replace(/=+$/, "").replace(/-/g, "+").replace(/_/g, "/");
  try {
    return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  } catch {
    return new Uint8Array();
  }
}

/** `PushSubscription.toJSON()` from the browser, checked. */
export const webPushSubscriptionSchema = z.object({
  endpoint: z.string().max(1024).refine(isPushEndpoint, "not a known push service"),
  expirationTime: z.number().nullable().optional(),
  keys: z.strictObject({
    // An uncompressed P-256 point (65 bytes, 0x04 first) and a 16-byte secret: anything
    // else can't be a browser's subscription (security review: made-up subscriptions)
    p256dh: base64url(80, 100).refine((k) => {
      const bytes = decode(k);
      return bytes.length === 65 && bytes[0] === 4;
    }, "not a P-256 public key"),
    auth: base64url(20, 30).refine((k) => decode(k).length === 16, "not a 16-byte secret"),
  }),
});
export type WebPushSubscription = z.infer<typeof webPushSubscriptionSchema>;

export const subscribeBodySchema = z.strictObject({
  subscription: webPushSubscriptionSchema,
  locale: z.string().refine(isLocale, "unknown language"),
});

// "subscribed": the quiet confirmation that also verifies a new subscription is real
export const pushKinds = ["ready", "reminder", "cancelled", "correction", "subscribed"] as const;
export type PushKind = (typeof pushKinds)[number];

/** What the service worker receives. Nothing personal: the number and the branch code. */
export const pushPayloadSchema = z.strictObject({
  v: z.literal(1),
  kind: z.enum(pushKinds),
  title: z.string().max(120),
  body: z.string().max(240),
  /** The "I'm coming" button, in the customer's language; only on ready and reminder. */
  coming: z.string().max(40).optional(),
  /** The branch's public code: the page to open, and the order the button acknowledges. */
  code: z.string().regex(/^[a-z0-9]{8}$/),
});
export type PushPayload = z.infer<typeof pushPayloadSchema>;

interface PushTexts {
  ready: string;
  reminder: string;
  cancelled: string;
  correction: string;
  correctionBody: string;
  subscribed: string;
  subscribedBody: string;
  coming: string;
}

// The pilot languages (decision 11). French and Lithuanian are drafts for review, like the
// page's texts. Other languages fall back to English until their native review.
const TEXTS: Partial<Record<Locale, PushTexts>> = {
  en: {
    ready: "Your order #{number} is ready!",
    reminder: "Order #{number} is waiting for you",
    cancelled: "Order #{number} was cancelled",
    correction: "Order #{number} needs a little more time",
    correctionBody: "We'll alert you again when it's ready.",
    subscribed: "Alerts are on for order #{number}",
    subscribedBody: "We'll alert you here when it's ready.",
    coming: "I'm coming",
  },
  fr: {
    ready: "Votre commande n°{number} est prête !",
    reminder: "La commande n°{number} vous attend",
    cancelled: "La commande n°{number} a été annulée",
    correction: "La commande n°{number} a besoin d'un peu plus de temps",
    correctionBody: "Nous vous préviendrons à nouveau quand elle sera prête.",
    subscribed: "Alertes activées pour la commande n°{number}",
    subscribedBody: "Nous vous préviendrons ici quand elle sera prête.",
    coming: "J'arrive",
  },
  lt: {
    ready: "Jūsų užsakymas #{number} paruoštas!",
    reminder: "Užsakymas #{number} jūsų laukia",
    cancelled: "Užsakymas #{number} atšauktas",
    correction: "Užsakymui #{number} reikia šiek tiek daugiau laiko",
    correctionBody: "Pranešime dar kartą, kai bus paruoštas.",
    subscribed: "Pranešimai įjungti užsakymui #{number}",
    subscribedBody: "Pranešime čia, kai bus paruoštas.",
    coming: "Jau einu",
  },
};

/** The push for one alert, in the subscription's language (English if not reviewed yet). */
export function pushMessage(
  locale: string,
  kind: PushKind,
  values: { number: string; pickupText: string; code: string },
): PushPayload {
  const texts = (isLocale(locale) ? TEXTS[locale] : undefined) ?? (TEXTS.en as PushTexts);
  const fill = (template: string) => template.replace("{number}", values.number);
  const body =
    kind === "correction"
      ? texts.correctionBody
      : kind === "subscribed"
        ? texts.subscribedBody
        : kind === "cancelled"
          ? ""
          : values.pickupText;
  return pushPayloadSchema.parse({
    v: 1,
    kind,
    title: fill(texts[kind]),
    body: body.slice(0, 240),
    ...(kind === "ready" || kind === "reminder" ? { coming: texts.coming } : {}),
    code: values.code,
  });
}
