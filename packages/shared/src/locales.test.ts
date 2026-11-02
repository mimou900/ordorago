import { describe, expect, it } from "vitest";
import { LAUNCH_LOCALES, PILOT_LIVE_LOCALES, isLocale, isRtl, liveLocales } from "./locales.ts";

describe("locales", () => {
  it("has the 13 launch languages", () => {
    expect(LAUNCH_LOCALES).toHaveLength(13);
  });

  it("only lt, fr and en are live for the pilot", () => {
    expect(PILOT_LIVE_LOCALES).toEqual(["lt", "fr", "en"]);
    expect(liveLocales([])).toEqual(["lt", "fr", "en"]);
  });

  it("adds a draft language once its flag is on, in launch order", () => {
    expect(liveLocales(["de", "ar"])).toEqual(["lt", "fr", "en", "ar", "de"]);
  });

  it("treats Arabic as right-to-left and the rest as left-to-right", () => {
    expect(isRtl("ar")).toBe(true);
    expect(LAUNCH_LOCALES.filter(isRtl)).toEqual(["ar"]);
  });

  it("recognises launch locales only", () => {
    expect(isLocale("lt")).toBe(true);
    expect(isLocale("nl")).toBe(false);
    expect(isLocale("LT")).toBe(false);
  });
});
