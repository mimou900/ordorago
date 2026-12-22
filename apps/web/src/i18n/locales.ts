// Which interface languages are live, and how a visitor's language is chosen.
// All 13 launch languages exist in @ordorago/shared; a language is offered only when its
// feature flag is on (decision 11) AND its messages file exists here.
import { isLocale, isRtl, liveLocales, type Locale } from "@ordorago/shared/locales";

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

/** Languages with a messages file in apps/web/messages. Drafts are added as they are written. */
export const MESSAGE_LOCALES: readonly Locale[] = ["lt", "fr", "en"];

/** Each language in its own name: data, not UI text, so it is never translated. */
export const NATIVE_NAMES: Record<Locale, string> = {
  lt: "Lietuvių",
  fr: "Français",
  en: "English",
  ru: "Русский",
  pl: "Polski",
  uk: "Українська",
  ar: "العربية",
  es: "Español",
  pt: "Português",
  de: "Deutsch",
  it: "Italiano",
  lv: "Latviešu",
  et: "Eesti",
};

/** LANGUAGE_FLAGS="de,ar" switches on reviewed drafts; the pilot runs with none. */
export function enabledLocales(flags = process.env.LANGUAGE_FLAGS ?? ""): Locale[] {
  const drafts = flags
    .split(",")
    .map((f) => f.trim())
    .filter(isLocale);
  return liveLocales(drafts).filter((l) => MESSAGE_LOCALES.includes(l));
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

/** Countries whose everyday language is one we speak. */
const COUNTRY_LOCALES: Partial<Record<string, Locale>> = {
  LT: "lt",
  FR: "fr",
  MC: "fr",
  // French overseas, which have country codes of their own
  GP: "fr",
  MQ: "fr",
  GF: "fr",
  RE: "fr",
  YT: "fr",
  NC: "fr",
  PF: "fr",
};

/**
 * Where the visitor is, for when we don't speak any language of their phone: a phone in
 * Japanese in Vilnius gets Lithuanian. The phone's own language always comes first.
 */
export function localeForCountry(country: string | null, enabled: readonly Locale[]): Locale {
  const locale = COUNTRY_LOCALES[country?.toUpperCase() ?? ""];
  return locale && enabled.includes(locale) ? locale : DEFAULT_LOCALE;
}

export const directionOf = (locale: Locale) => (isRtl(locale) ? "rtl" : "ltr");
