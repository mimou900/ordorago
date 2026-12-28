// Which interface languages are live, and how a visitor's language is chosen.
// The languages themselves are listed in @ordorago/shared/locales (docs/languages.md).
import {
  LANGUAGES,
  LOCALES,
  isLocale,
  isRtl,
  liveLocales,
  localeOfCountry,
  type Locale,
} from "@ordorago/shared/locales";

export const LOCALE_COOKIE = "NEXT_LOCALE";
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE_OPTIONS = {
  path: "/",
  maxAge: 60 * 60 * 24 * 365,
  sameSite: "lax",
  httpOnly: true,
} as const;
/** The language in the website's address, passed on by src/proxy.ts. */
export const LOCALE_HEADER = "x-ordorago-locale";
/** The visitor's country, added by Vercel. Only read, never stored. */
export const COUNTRY_HEADER = "x-vercel-ip-country";

export const NATIVE_NAMES = Object.fromEntries(
  LOCALES.map((l) => [l, LANGUAGES[l].name]),
) as Record<Locale, string>;

/**
 * LANGUAGE_FLAGS="de,ar" shows drafts, to read them in place on staging or a computer of ours. A
 * language goes live in the list itself (`status: "live"`), where the tests check it is complete.
 */
export function enabledLocales(flags = process.env.LANGUAGE_FLAGS ?? ""): Locale[] {
  const drafts = flags
    .split(",")
    .map((f) => f.trim())
    .filter(isLocale);
  return liveLocales(drafts);
}

/**
 * The saved choice if it is live, else the first live language the browser asks for, else
 * `fallback` (a branch's main language on the customer page).
 */
export function pickLocale(
  saved: string | undefined,
  acceptLanguage: string | null,
  enabled: readonly Locale[],
  fallback: Locale = DEFAULT_LOCALE,
): Locale {
  if (saved && isLocale(saved) && enabled.includes(saved)) return saved;
  for (const part of (acceptLanguage ?? "").split(",")) {
    const [tag = "", quality = ""] = part.split(";");
    const code = tag.trim().split("-")[0]?.toLowerCase() ?? "";
    if (/^\s*q=0(\.0*)?\s*$/.test(quality)) continue;
    if (isLocale(code) && enabled.includes(code)) return code;
  }
  return fallback;
}

/**
 * Where the visitor is, for when we don't speak any language of their phone: a phone in
 * Japanese in Vilnius gets Lithuanian. The phone's own language always comes first.
 */
export function localeForCountry(country: string | null, enabled: readonly Locale[]): Locale {
  const locale = localeOfCountry(country);
  return locale && enabled.includes(locale) ? locale : DEFAULT_LOCALE;
}

export const directionOf = (locale: Locale) => (isRtl(locale) ? "rtl" : "ltr");
