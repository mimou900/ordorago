import { describe, expect, it } from "vitest";
import { defaultsFor, makeSlug, previewNumber, timezoneOptions, formatFromReceipt } from "./setup";

describe("makeSlug", () => {
  const fixed = () => "x1y2z";
  it.each([
    ["Vilnius Old Town", "vilnius-old-town-x1y2z"],
    ["Kepykla „Švieži kepiniai“", "kepykla-sviezi-kepiniai-x1y2z"],
    ["Café du Marché", "cafe-du-marche-x1y2z"],
    ["  --  ", "location-x1y2z"],
    ["Ресторан", "location-x1y2z"],
  ])("%j → %s", (name, slug) => {
    expect(makeSlug(name, fixed)).toBe(slug);
  });

  it("always matches the API's slug rule", () => {
    for (const name of ["A", "Ąžuolas & Co.", "x".repeat(200), "--a--b--"]) {
      expect(makeSlug(name)).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(makeSlug(name).length).toBeLessThanOrEqual(60);
    }
  });
});

describe("defaultsFor", () => {
  it("uses the country's languages that are live", () => {
    expect(defaultsFor("LT", ["lt", "fr", "en"])).toEqual({
      languages: ["lt", "en"],
      timezone: "Europe/Vilnius",
    });
  });

  it("drops languages that are not live yet", () => {
    expect(defaultsFor("LV", ["lt", "fr", "en"]).languages).toEqual(["en"]);
  });

  it("falls back to English when none of the country's languages is live", () => {
    expect(defaultsFor("EE", ["lt", "fr"]).languages).toEqual(["en"]);
  });
});

describe("timezoneOptions", () => {
  it("puts the preferred zone first and never repeats one", () => {
    const options = timezoneOptions("Europe/Paris", "Europe/Paris");
    expect(options[0]).toBe("Europe/Paris");
    expect(new Set(options).size).toBe(options.length);
  });
});

describe("previewNumber", () => {
  it.each([
    [{ kind: "range", min: 1, max: 999 }, "034"],
    [{ kind: "range", min: 1, max: 50 }, "34"],
    [{ kind: "range", min: 100, max: 999 }, "100"],
    [{ kind: "prefix", prefix: "a", digits: 3 }, "A034"],
    [{ kind: "range", min: 50, max: 10 }, null],
    [{ kind: "prefix", prefix: "7", digits: 3 }, null],
    [{ kind: "prefix", prefix: "A", digits: 0 }, null],
  ] as const)("%j → %s", (format, expected) => {
    expect(previewNumber(format)).toBe(expected);
  });
});

describe("order numbers from one receipt", () => {
  it.each([
    ["34", "digits", { kind: "range", min: 1, max: 999 }],
    [" #0034 ", "digits", { kind: "range", min: 1, max: 9999 }],
    ["A34", "letter", { kind: "prefix", prefix: "A", digits: 3 }],
    ["tk-1204", "letter", { kind: "prefix", prefix: "TK", digits: 4 }],
    ["A34", "digits", null],
    ["34", "letter", null],
    ["", "digits", null],
    ["1234567", "digits", null],
  ] as const)("%s as %s", (typed, kind, expected) => {
    expect(formatFromReceipt(typed, kind)).toEqual(expected);
  });
});
