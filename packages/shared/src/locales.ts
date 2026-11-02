// Customer languages (CLAUDE.md rule 5). All 13 launch languages exist in the code; only
// the pilot ones are live. The others are switched on per language after native review.

export const LAUNCH_LOCALES = [
  "lt",
  "fr",
  "en",
  "ru",
  "pl",
  "uk",
  "ar",
  "es",
  "pt",
  "de",
  "it",
  "lv",
  "et",
] as const;
export type Locale = (typeof LAUNCH_LOCALES)[number];

/** Fully reviewed and live for the pilot (decision 11). */
export const PILOT_LIVE_LOCALES = ["lt", "fr", "en"] as const satisfies readonly Locale[];

const RTL_LOCALES: ReadonlySet<Locale> = new Set(["ar"]);

export const isLocale = (value: string): value is Locale =>
  (LAUNCH_LOCALES as readonly string[]).includes(value);

export const isRtl = (locale: Locale) => RTL_LOCALES.has(locale);

/** Pilot locales plus the machine-drafted ones whose feature flag has been switched on. */
export function liveLocales(enabledDrafts: readonly Locale[]): Locale[] {
  const live = new Set<Locale>([...PILOT_LIVE_LOCALES, ...enabledDrafts]);
  return LAUNCH_LOCALES.filter((locale) => live.has(locale));
}
