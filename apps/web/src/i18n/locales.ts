// Which interface languages are live, and how a visitor's language is chosen.
// All 13 launch languages exist in @ordorago/shared; a language is offered only when its
// feature flag is on (decision 11) AND its messages file exists here.
import { isLocale, isRtl, liveLocales, type Locale } from "@ordorago/shared/locales";

export const LOCALE_COOKIE = "NEXT_LOCALE";
export const DEFAULT_LOCALE: Locale = "en";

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
    const code = part.trim().slice(0, 2).toLowerCase();
    if (isLocale(code) && enabled.includes(code)) return code;
  }
  return fallback;
}

export const directionOf = (locale: Locale) => (isRtl(locale) ? "rtl" : "ltr");
