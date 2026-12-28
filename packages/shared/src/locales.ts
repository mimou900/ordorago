// Every language we know, in one list. Adding or switching on a language starts here and only
// here: the website, the app, the server, search engines and the tests all read this list.
// How to add one, step by step: docs/languages.md (`pnpm lang`).

export interface Language {
  /** Its own name for itself: data, not UI text, so it is never translated. */
  name: string;
  /** Language and country, as link previews want it. */
  region: string;
  /**
   * planned: known, nothing written yet.
   * draft: apps/web/messages/<code>.json exists; seen only where LANGUAGE_FLAGS names it, and
   *   whatever is not translated yet shows in English.
   * live: read by a native speaker, complete, and offered to everyone (CLAUDE.md rule 5).
   */
  status: "planned" | "draft" | "live";
  /** Countries where it is what most people speak, the largest first. */
  countries: readonly string[];
  rtl?: true;
  /** The website's screens and films exist in it; the others show the English ones. */
  pictures?: true;
}

export const LANGUAGES = {
  lt: { name: "Lietuvių", region: "lt_LT", status: "live", countries: ["LT"], pictures: true },
  fr: {
    name: "Français",
    region: "fr_FR",
    status: "live",
    // With the French overseas, which have country codes of their own
    countries: ["FR", "MC", "GP", "MQ", "GF", "RE", "YT", "NC", "PF"],
    pictures: true,
  },
  en: {
    name: "English",
    region: "en_GB",
    status: "live",
    countries: ["GB", "IE", "GI", "GG", "IM", "JE"],
    pictures: true,
  },
  ru: { name: "Русский", region: "ru_RU", status: "planned", countries: [] },
  pl: { name: "Polski", region: "pl_PL", status: "planned", countries: ["PL"] },
  uk: { name: "Українська", region: "uk_UA", status: "planned", countries: ["UA"] },
  ar: { name: "العربية", region: "ar_AR", status: "planned", countries: [], rtl: true },
  es: { name: "Español", region: "es_ES", status: "planned", countries: ["ES"] },
  pt: { name: "Português", region: "pt_PT", status: "planned", countries: ["PT"] },
  de: { name: "Deutsch", region: "de_DE", status: "planned", countries: ["DE", "AT", "LI"] },
  it: { name: "Italiano", region: "it_IT", status: "planned", countries: ["IT", "SM", "VA"] },
  lv: { name: "Latviešu", region: "lv_LV", status: "planned", countries: ["LV"] },
  et: { name: "Eesti", region: "et_EE", status: "planned", countries: ["EE"] },
  // The other official languages of the EU, then the rest of docs/blueprint.md "Languages"
  bg: { name: "Български", region: "bg_BG", status: "planned", countries: ["BG"] },
  hr: { name: "Hrvatski", region: "hr_HR", status: "planned", countries: ["HR"] },
  cs: { name: "Čeština", region: "cs_CZ", status: "planned", countries: ["CZ"] },
  da: { name: "Dansk", region: "da_DK", status: "planned", countries: ["DK"] },
  nl: { name: "Nederlands", region: "nl_NL", status: "planned", countries: ["NL"] },
  fi: { name: "Suomi", region: "fi_FI", status: "planned", countries: ["FI"] },
  el: { name: "Ελληνικά", region: "el_GR", status: "planned", countries: ["GR", "CY"] },
  hu: { name: "Magyar", region: "hu_HU", status: "planned", countries: ["HU"] },
  ro: { name: "Română", region: "ro_RO", status: "planned", countries: ["RO", "MD"] },
  sk: { name: "Slovenčina", region: "sk_SK", status: "planned", countries: ["SK"] },
  sl: { name: "Slovenščina", region: "sl_SI", status: "planned", countries: ["SI"] },
  sv: { name: "Svenska", region: "sv_SE", status: "planned", countries: ["SE"] },
  nb: { name: "Norsk bokmål", region: "nb_NO", status: "planned", countries: ["NO"] },
  ca: { name: "Català", region: "ca_ES", status: "planned", countries: ["AD"] },
  tr: { name: "Türkçe", region: "tr_TR", status: "planned", countries: ["TR"] },
  be: { name: "Беларуская", region: "be_BY", status: "planned", countries: [] },
  zh: { name: "简体中文", region: "zh_CN", status: "planned", countries: [] },
} as const satisfies Record<string, Language>;

export type Locale = keyof typeof LANGUAGES;

export const LOCALES = Object.keys(LANGUAGES) as [Locale, ...Locale[]];

const info = (locale: Locale): Language => LANGUAGES[locale];

/** Offered to everyone. */
export const LIVE_LOCALES = LOCALES.filter((l) => info(l).status === "live");

/** With texts in apps/web/messages: live, or being translated. */
export const WRITTEN_LOCALES = LOCALES.filter((l) => info(l).status !== "planned");

/**
 * The languages inside the iPhone app (decision 11). Its texts are built into it, so a new
 * language joins this list together with an app update, later than on the web.
 */
export const PILOT_LIVE_LOCALES = ["lt", "fr", "en"] as const satisfies readonly Locale[];

export const isLocale = (value: string): value is Locale =>
  (LOCALES as readonly string[]).includes(value);

export const isRtl = (locale: Locale) => info(locale).rtl === true;

export const hasPictures = (locale: string) => isLocale(locale) && info(locale).pictures === true;

/** The live languages, plus the drafts whose flag has been switched on. */
export function liveLocales(enabledDrafts: readonly Locale[]): Locale[] {
  return LOCALES.filter(
    (l) => LIVE_LOCALES.includes(l) || (WRITTEN_LOCALES.includes(l) && enabledDrafts.includes(l)),
  );
}

/** What most people of a country speak, when we know the language at all. */
export function localeOfCountry(country: string | null): Locale | undefined {
  const code = country?.toUpperCase() ?? "";
  return LOCALES.find((l) => info(l).countries.includes(code));
}
