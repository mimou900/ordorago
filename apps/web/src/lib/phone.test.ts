import { describe, expect, it } from "vitest";
import {
  callingCode,
  countryOfCode,
  PHONE_COUNTRIES,
  phoneExample,
  readPhone,
  withoutCode,
  type PhoneCountry,
} from "./phone";

describe("readPhone", () => {
  it.each([
    ["612 34567", "LT", "+37061234567"],
    ["0 612 34567", "LT", "+37061234567"],
    // The old way of dialling in Lithuania
    ["8 612 34567", "LT", "+37061234567"],
    ["(0-612) 34.567", "LT", "+37061234567"],
    ["+370 612 34567", "LT", "+37061234567"],
    ["00 370 612 34567", "LT", "+37061234567"],
    ["370 612 34567", "LT", "+37061234567"],
    ["+370 (0) 612 34567", "LT", "+37061234567"],
    ["(+370) 612 34567", "LT", "+37061234567"],
    ["06 12 34 56 78", "FR", "+33612345678"],
    ["+33 (0)6 12 34 56 78", "FR", "+33612345678"],
    ["６１２ ３４５６７", "LT", "+37061234567"],
    ["٦١٢٣٤٥٦٧", "LT", "+37061234567"],
    // Italian numbers keep their 0
    ["06 1234 5678", "IT", "+390612345678"],
    ["07400 123456", "GB", "+447400123456"],
  ] as const)("%s in %s", (typed, country, e164) => {
    expect(readPhone(typed, country)).toEqual({ ok: true, country, e164 });
  });

  it("follows the code in the number, not the country chosen before", () => {
    expect(readPhone("+33 6 12 34 56 78", "LT")).toEqual({
      ok: true,
      country: "FR",
      e164: "+33612345678",
    });
    // The Vatican and Italy share +39, Kazakhstan and Russia +7
    expect(readPhone("+39 312 345 6789", "LT")).toMatchObject({ country: "IT" });
    expect(readPhone("+7 771 000 9998", "LT")).toMatchObject({ ok: true });
  });

  it.each([
    ["", "LT", "empty"],
    [" - ", "LT", "empty"],
    ["call me", "LT", "letters"],
    ["612 3456", "LT", "short"],
    ["0612 3456", "LT", "short"],
    ["612 345 678", "LT", "long"],
    ["+370 612 345", "FR", "short"],
    ["112 34567", "LT", "wrong"],
    ["+999 123 4567", "LT", "wrong"],
  ] as const)("%j in %s: %s", (typed, country, problem) => {
    expect(readPhone(typed, country)).toEqual({ ok: false, problem });
  });

  it("knows every country: its own example is right, at home and from abroad", () => {
    expect(PHONE_COUNTRIES.length).toBeGreaterThan(240);
    for (const country of PHONE_COUNTRIES) {
      const example = phoneExample(country);
      if (!example) continue;
      const e164 = `+${callingCode(country)}${example}`;
      expect(readPhone(example, country)).toEqual({ ok: true, country, e164 });
      expect(readPhone(e164, country)).toEqual({ ok: true, country, e164 });
      expect(readPhone(e164, "LT")).toMatchObject({ ok: true, e164 });
    }
  });
});

describe("countryOfCode", () => {
  it.each([
    ["+33", "LT", "FR"],
    ["0033 6", "LT", "FR"],
    ["+44 7", "LT", "GB"],
    ["+1", "CA", "CA"],
    ["612", "LT", null],
    ["+", "LT", null],
  ] as const)("%s from %s: %s", (typed, chosen, country) => {
    expect(countryOfCode(typed, chosen as PhoneCountry)).toBe(country);
  });
});

describe("withoutCode", () => {
  it.each([
    ["+370 612 34567", "LT", "612 34567"],
    ["00370-612-34567", "LT", "612-34567"],
    ["+33 (0)6 12 34 56 78", "FR", "(0)6 12 34 56 78"],
    ["612 34567", "LT", "612 34567"],
  ] as const)("%s", (typed, country, shown) => {
    expect(withoutCode(typed, country)).toBe(shown);
  });
});
