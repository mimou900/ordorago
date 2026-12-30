// Input schemas shared by the API (validation) and the web app (forms). Field names follow
// docs/blueprint.md §3; settings live in branches.settings (jsonb).
import { placeSchema } from "./place.ts";
import { lookSchema } from "./looks.ts";
import { plainLine } from "./plain-line.ts";
import { z } from "zod";
import { branchLinksUpdateSchema } from "./links.ts";
import { LOCALES } from "./locales.ts";

const name = z.string().trim().min(1).max(120);

export const localeSchema = z.enum(LOCALES);

export const numberFormatSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("range"),
      min: z.int().min(0).max(999_999),
      max: z.int().min(1).max(999_999),
    })
    .refine((f) => f.min <= f.max, { message: "min must not be above max", path: ["min"] }),
  z.object({
    kind: z.literal("prefix"),
    // One letter, optionally followed by up to two letters or digits: "A", "K7", "TA"
    prefix: z
      .string()
      .trim()
      .regex(/^[A-Za-z][A-Za-z0-9]{0,2}$/)
      .transform((p) => p.toUpperCase()),
    digits: z.int().min(1).max(6),
  }),
]);

export const ORDER_QR_MODES = ["staff", "auto"] as const;
export type OrderQrMode = (typeof ORDER_QR_MODES)[number];

/**
 * How customers join at the counter (decision 63), by how busy it is. "first": they scan before
 * anything else, and the counter accepts the number on their phone (decision 91).
 */
export const COUNTER_MODES = ["one", "two", "tickets", "first"] as const;
export type CounterMode = (typeof COUNTER_MODES)[number];

/** Who puts an order on the staff's list: anybody typing a number, or only the counter. */
export const ORDER_GUARDS = ["open", "added"] as const;
export type OrderGuard = (typeof ORDER_GUARDS)[number];

const settingsFields = {
  /** First READY reminder after this many seconds (Blueprint §6: about 2 minutes). */
  reminderDelaySeconds: z.int().min(30).max(1800),
  /** Blueprint §6: 1 after about 2 minutes, 1 more after 5. */
  maxReminders: z.int().min(0).max(3),
  /** Open orders expire this many hours after they were created. */
  autoCloseHours: z.int().min(1).max(24),
  numberFormat: numberFormatSchema,
  /** Languages offered on the customer page, in the owner's order of preference. */
  languages: z
    .array(localeSchema)
    .min(1)
    .refine((list) => new Set(list).size === list.length, { message: "duplicate language" }),
  /**
   * How a new order's number reaches the order QR screen (decision 56): staff type the
   * receipt's number, or ORDORAGO gives the next one.
   */
  orderQr: z.enum(ORDER_QR_MODES),
  /** One printed code, two of them, a numbered ticket each, or scan first. */
  counter: z.enum(COUNTER_MODES),
  /** "added": a number the counter never added opens nothing (decision 72). */
  guard: z.enum(ORDER_GUARDS),
  /** Set: only phones near here can open an order with the printed code (decision 72). */
  place: placeSchema.nullable(),
};

/** For creating a branch: anything not sent gets the Blueprint default. */
export const branchSettingsSchema = z.object({
  reminderDelaySeconds: settingsFields.reminderDelaySeconds.default(120),
  maxReminders: settingsFields.maxReminders.default(2),
  autoCloseHours: settingsFields.autoCloseHours.default(4),
  numberFormat: settingsFields.numberFormat.default({ kind: "range", min: 1, max: 999 }),
  languages: settingsFields.languages.default(["en"]),
  // Staff typing it always matches the receipt
  orderQr: settingsFields.orderQr.default("staff"),
  counter: settingsFields.counter.default("one"),
  // Restaurants that already work with typed numbers keep working the same way
  guard: settingsFields.guard.default("open"),
  place: settingsFields.place.default(null),
});

/** For updates: only what is sent, no defaults, so stored settings are never reset. */
export const branchSettingsUpdateSchema = z.object(settingsFields).partial();

const timeZone = z.string().refine(
  (tz) => {
    // Names only: Postgres reads a bare offset like "+02:00" the other way round
    if (!/^[A-Za-z]/.test(tz)) return false;
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  },
  { message: "unknown time zone" },
);

/** A business phone as people type it: digits with spaces, dashes, dots or brackets. */
export const businessPhoneSchema = z
  .string()
  .trim()
  .max(30)
  .regex(/^\+?[0-9 ()./-]+$/)
  .refine((v) => v.replace(/\D/g, "").length >= 6, { message: "too few digits" });

/** The restaurant's website or Google Maps link: a public https page. */
export const businessLinkSchema = z
  .string()
  .trim()
  .max(500)
  .pipe(z.url({ protocol: /^https$/, hostname: z.regexes.domain }));

const branchFields = z.object({
  name,
  /** Used in URLs: lower case letters, digits and single dashes. */
  slug: z
    .string()
    .min(3)
    .max(60)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  timezone: timeZone,
  defaultLocale: localeSchema,
  pickupText: z.string().trim().min(1).max(200),
});

export const branchCreateSchema = branchFields
  .extend({ settings: branchSettingsSchema.prefault({}) })
  .refine((b) => b.settings.languages.includes(b.defaultLocale), {
    message: "the default language must be one of the branch languages",
    path: ["defaultLocale"],
  });

/**
 * Partial update. Whether the default language is still offered depends on the stored
 * branch, so the API checks that rule after merging the update.
 */
export const branchUpdateSchema = branchFields
  .extend({ settings: branchSettingsUpdateSchema, links: branchLinksUpdateSchema })
  .partial();

/**
 * A new restaurant (decision 49): its name and country, plus the details ORDORAGO uses to
 * check it is real. Customers never see the phone or the company number.
 */
export const organizationCreateSchema = z.object({
  /** ISO 3166-1 alpha-2, e.g. "LT", "FR". */
  country: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2}$/)
    .transform((c) => c.toUpperCase()),
  name: plainLine(120).min(1),
  address: plainLine(300).min(5),
  websiteUrl: businessLinkSchema,
  phone: businessPhoneSchema,
  /** VAT or company number, optional: an empty field means none. */
  companyNumber: plainLine(40)
    .optional()
    .transform((v) => (v ? v : undefined)),
  /** What they cook (decision 62), chosen in the dashboard since decision 88. */
  look: lookSchema.optional(),
  /** Its first location, made in the same step (decision 88). */
  branch: branchCreateSchema.optional(),
});

/** What we can ask a restaurant to correct before we decide (decision 65). */
export const FIX_FIELDS = ["companyNumber", "address", "websiteUrl", "phone"] as const;
export type FixField = (typeof FIX_FIELDS)[number];

/** The owner's corrections: only what we check, nothing else of the restaurant. */
export const organizationFixSchema = organizationCreateSchema
  .pick({ name: true, address: true, websiteUrl: true, phone: true, companyNumber: true })
  .partial();

export type NumberFormatInput = z.input<typeof numberFormatSchema>;
export type BranchSettings = z.output<typeof branchSettingsSchema>;
export type OrganizationCreate = z.output<typeof organizationCreateSchema>;
export type BranchCreate = z.output<typeof branchCreateSchema>;
export type BranchUpdate = z.output<typeof branchUpdateSchema>;
