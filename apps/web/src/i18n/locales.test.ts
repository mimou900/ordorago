import { describe, expect, it } from "vitest";
import { directionOf, enabledLocales, pickLocale } from "./locales";

describe("enabledLocales", () => {
  it("offers only the pilot languages when no flag is on", () => {
    expect(enabledLocales("")).toEqual(["lt", "fr", "en"]);
  });

  it("keeps a flagged language out until someone has started writing it", () => {
    expect(enabledLocales("de, ar, nonsense")).toEqual(["lt", "fr", "en"]);
  });
});

describe("pickLocale", () => {
  const live = ["lt", "fr", "en"] as const;

  it("uses the saved choice when it is live", () => {
    expect(pickLocale("fr", "lt,en;q=0.8", live)).toBe("fr");
  });

  it("ignores a saved choice that is not live, then follows the browser", () => {
    expect(pickLocale("de", "de-DE,lt;q=0.9", live)).toBe("lt");
  });

  it("reads whole language names, and skips what the browser refuses", () => {
    expect(pickLocale(undefined, "ltg,fr;q=0.5", live)).toBe("fr");
    expect(pickLocale(undefined, "lt;q=0,fr;q=0.5", live)).toBe("fr");
  });

  it("falls back to English", () => {
    expect(pickLocale(undefined, "ja,zh;q=0.8", live)).toBe("en");
    expect(pickLocale(undefined, null, live)).toBe("en");
    // The customer page passes the branch's main language as the fallback
    expect(pickLocale(undefined, "ja", live, "lt")).toBe("lt");
  });
});

describe("directionOf", () => {
  it("is right-to-left for Arabic only", () => {
    expect(directionOf("ar")).toBe("rtl");
    for (const l of ["lt", "fr", "en", "ru", "uk", "de"] as const)
      expect(directionOf(l)).toBe("ltr");
  });
});
