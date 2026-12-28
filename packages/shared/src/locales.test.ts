import { describe, expect, it } from "vitest";
import {
  LANGUAGES,
  LIVE_LOCALES,
  LOCALES,
  PILOT_LIVE_LOCALES,
  hasPictures,
  isLocale,
  isRtl,
  liveLocales,
  localeOfCountry,
  type Language,
} from "./locales.ts";

describe("the list of languages", () => {
  it("starts with the 13 launch languages, then the rest of Europe", () => {
    expect(LOCALES.slice(0, 13).join(" ")).toBe("lt fr en ru pl uk ar es pt de it lv et");
    expect(LOCALES).toHaveLength(30);
  });

  it("only lt, fr and en are live for the pilot", () => {
    expect(LIVE_LOCALES).toEqual(["lt", "fr", "en"]);
    expect(liveLocales([])).toEqual(["lt", "fr", "en"]);
  });

  it("the iPhone app has no language the web does not", () => {
    for (const l of PILOT_LIVE_LOCALES) expect(LIVE_LOCALES).toContain(l);
  });

  it("a flag cannot switch on a language nobody has written", () => {
    expect(liveLocales(["de", "ar"])).toEqual(["lt", "fr", "en"]);
  });

  it("every entry is complete, and no country has two languages", () => {
    const countries = LOCALES.flatMap((l) => [...LANGUAGES[l].countries]);
    expect(new Set(countries).size).toBe(countries.length);
    for (const locale of LOCALES) {
      const { name, region, status, pictures }: Language = LANGUAGES[locale];
      expect(locale).toMatch(/^[a-z]{2}$/);
      expect(region.startsWith(`${locale}_`), locale).toBe(true);
      expect(new Intl.DisplayNames(["en"], { type: "language" }).of(locale)).not.toBe(locale);
      expect(name.length).toBeGreaterThan(2);
      if (pictures) expect(status, locale).toBe("live");
    }
  });

  it("treats Arabic as right-to-left and the rest as left-to-right", () => {
    expect(LOCALES.filter(isRtl)).toEqual(["ar"]);
  });

  it("recognises our languages only", () => {
    expect(isLocale("lt")).toBe(true);
    expect(isLocale("nl")).toBe(true);
    expect(isLocale("ja")).toBe(false);
    expect(isLocale("LT")).toBe(false);
    expect(hasPictures("fr")).toBe(true);
    expect(hasPictures("de")).toBe(false);
    expect(hasPictures("toString")).toBe(false);
  });

  it("knows what a country speaks", () => {
    expect(localeOfCountry("LT")).toBe("lt");
    expect(localeOfCountry("re")).toBe("fr");
    expect(localeOfCountry("AT")).toBe("de");
    expect(localeOfCountry("JP")).toBeUndefined();
    expect(localeOfCountry(null)).toBeUndefined();
  });
});
