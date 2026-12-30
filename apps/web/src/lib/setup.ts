// Small pure helpers for owner setup: country defaults, slugs, number-format preview.
import { LANGUAGES, isLocale, localeOfCountry, type Locale } from "@ordorago/shared/locales";
import { parseOrderNumber, type NumberFormat } from "@ordorago/shared/number-format";

/**
 * Where a restaurant can sign up: Europe, with what a new location starts with: its time zone and
 * its languages (those that are live). The country's main language comes from the list of languages
 * and English is always there, so a new language needs nothing here. Names come from the browser
 * (Intl.DisplayNames), in every language. Russia and Belarus are left out: EU sanctions.
 */
const EUROPE = {
  AL: [[], "Europe/Tirane"],
  AD: [["es", "fr"], "Europe/Andorra"],
  AM: [["ru"], "Asia/Yerevan"],
  AT: [["de"], "Europe/Vienna"],
  AZ: [["ru"], "Asia/Baku"],
  BE: [["fr"], "Europe/Brussels"],
  BA: [[], "Europe/Sarajevo"],
  BG: [[], "Europe/Sofia"],
  HR: [[], "Europe/Zagreb"],
  CY: [[], "Asia/Nicosia"],
  CZ: [[], "Europe/Prague"],
  DK: [[], "Europe/Copenhagen"],
  EE: [["et"], "Europe/Tallinn"],
  FO: [[], "Atlantic/Faroe"],
  FI: [[], "Europe/Helsinki"],
  FR: [["fr"], "Europe/Paris"],
  GE: [[], "Asia/Tbilisi"],
  DE: [["de"], "Europe/Berlin"],
  GI: [["es"], "Europe/Gibraltar"],
  GR: [[], "Europe/Athens"],
  GG: [[], "Europe/Guernsey"],
  HU: [[], "Europe/Budapest"],
  IS: [[], "Atlantic/Reykjavik"],
  IE: [[], "Europe/Dublin"],
  IM: [[], "Europe/Isle_of_Man"],
  IT: [["it"], "Europe/Rome"],
  JE: [[], "Europe/Jersey"],
  XK: [[], "Europe/Belgrade"],
  LV: [["lv"], "Europe/Riga"],
  LI: [["de"], "Europe/Vaduz"],
  LT: [["lt"], "Europe/Vilnius"],
  LU: [["fr", "de"], "Europe/Luxembourg"],
  MT: [[], "Europe/Malta"],
  MD: [["ru"], "Europe/Chisinau"],
  MC: [["fr"], "Europe/Monaco"],
  ME: [[], "Europe/Podgorica"],
  NL: [[], "Europe/Amsterdam"],
  MK: [[], "Europe/Skopje"],
  NO: [[], "Europe/Oslo"],
  PL: [["pl"], "Europe/Warsaw"],
  PT: [["pt"], "Europe/Lisbon"],
  RO: [[], "Europe/Bucharest"],
  SM: [["it"], "Europe/San_Marino"],
  RS: [[], "Europe/Belgrade"],
  SK: [[], "Europe/Bratislava"],
  SI: [[], "Europe/Ljubljana"],
  ES: [["es"], "Europe/Madrid"],
  SE: [[], "Europe/Stockholm"],
  CH: [["de", "fr", "it"], "Europe/Zurich"],
  TR: [[], "Europe/Istanbul"],
  UA: [["uk"], "Europe/Kyiv"],
  GB: [[], "Europe/London"],
  VA: [["it"], "Europe/Vatican"],
} as const satisfies Record<string, readonly [readonly Locale[], string]>;

export type Country = keyof typeof EUROPE;
export const COUNTRIES = Object.keys(EUROPE) as Country[];
export const isCountry = (code: string): code is Country => Object.hasOwn(EUROPE, code);

/** Languages and time zone for a new location, keeping only languages that are live. */
export function defaultsFor(country: string, live: readonly Locale[]) {
  const [spoken, timezone] = EUROPE[isCountry(country) ? country : "LT"];
  const main = localeOfCountry(country);
  const languages = [...new Set<Locale>([...(main ? [main] : []), ...spoken, "en"])].filter((l) =>
    live.includes(l),
  );
  return {
    languages: languages.length > 0 ? languages : (["en"] as Locale[]),
    timezone,
  };
}

/** No number on the receipts, or not known yet: we give them ourselves, 001 to 999. */
export const NO_NUMBERS = { kind: "range", min: 1, max: 999 } as const satisfies NumberFormat;

/**
 * A new restaurant's first location (decision 88): what fits most restaurants of the country, so
 * nobody is asked anything to sign up. Customers scan the one printed code and get a number, the
 * counter accepts it (decision 93); a till that prints its own numbers is in the settings.
 */
export function firstLocation(
  name: string,
  country: string,
  pickups: Partial<Record<Locale, string>>,
) {
  const { languages, timezone } = defaultsFor(country, Object.keys(pickups) as Locale[]);
  const defaultLocale = languages[0] ?? "en";
  return {
    name,
    slug: makeSlug(name),
    timezone,
    defaultLocale,
    pickupText: pickups[defaultLocale] ?? name,
    settings: {
      numberFormat: NO_NUMBERS,
      languages,
      orderQr: "auto",
      counter: "first",
      // Only the counter makes orders: made-up numbers never reach the staff screen
      guard: "added",
    },
  };
}

/** Chosen before they touch it: where their connection comes from, else by their language. */
export const countryFor = (connection: string | null, locale: string): Country => {
  const here = connection?.toUpperCase() ?? "";
  if (isCountry(here)) return here;
  // English is spoken in all of them, so it says nothing about the country
  const home = isLocale(locale) && locale !== "en" ? LANGUAGES[locale].countries[0] : undefined;
  return home && isCountry(home) ? home : "LT";
};

/** Time zones offered: the country's, the browser's, then the pilot markets. */
export function timezoneOptions(preferred: string, browser?: string): string[] {
  return [
    ...new Set([
      preferred,
      browser,
      "Europe/Vilnius",
      "Europe/Paris",
      "Europe/Riga",
      "Europe/Tallinn",
    ]),
  ].filter((tz): tz is string => typeof tz === "string" && tz.length > 0);
}

/**
 * URL-safe id for a location. Owners never see it (customers arrive by QR code), so a short
 * random suffix keeps it unique without asking them to pick one.
 */
export function makeSlug(name: string, random: () => string = randomSuffix): string {
  const base = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return `${base || "location"}-${random()}`;
}

function randomSuffix() {
  const bytes = crypto.getRandomValues(new Uint8Array(3));
  return Array.from(bytes, (b) => b.toString(36).padStart(2, "0"))
    .join("")
    .slice(0, 5);
}

/** What a customer would type for order 34 under this format, or null if the format is invalid. */
export function previewNumber(format: NumberFormat): string | null {
  if (format.kind === "range") {
    if (!(format.min >= 0 && format.max >= 1 && format.min <= format.max && format.max <= 999_999))
      return null;
    const sample = Math.min(Math.max(34, format.min), format.max);
    const parsed = parseOrderNumber(String(sample), format);
    return parsed.ok ? parsed.number : null;
  }
  if (!/^[A-Za-z][A-Za-z0-9]{0,2}$/.test(format.prefix) || format.digits < 1 || format.digits > 6)
    return null;
  const parsed = parseOrderNumber(`${format.prefix}34`, {
    ...format,
    prefix: format.prefix.toUpperCase(),
  });
  return parsed.ok ? parsed.number : null;
}

/**
 * The order numbers of a restaurant, from one number on its receipts: "34" and "1234" are
 * numbers up to 999 or 9999, "B-034" is the letter B and three digits. Null when it is not a
 * number we can use.
 */
export function formatFromReceipt(typed: string, kind: "digits" | "letter"): NumberFormat | null {
  const text = typed
    .normalize("NFKC")
    .replace(/[\s#-]/g, "")
    .toUpperCase();
  if (kind === "digits") {
    if (!/^\d{1,6}$/.test(text)) return null;
    return { kind: "range", min: 1, max: 10 ** Math.max(3, text.length) - 1 };
  }
  const [, prefix, digits] = /^([A-Z]{1,3})(\d{1,6})$/.exec(text) ?? [];
  return prefix && digits ? { kind: "prefix", prefix, digits: Math.max(3, digits.length) } : null;
}
