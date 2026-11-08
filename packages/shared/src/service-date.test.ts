import { describe, expect, it } from "vitest";
import { serviceDateFor } from "./service-date.ts";

describe("serviceDateFor: the day order numbers belong to, at the branch", () => {
  it("is the branch's local calendar date", () => {
    expect(serviceDateFor("Europe/Vilnius", new Date("2026-11-05T10:00:00Z"))).toBe("2026-11-05");
  });

  it("starts a new day at local midnight, not UTC midnight", () => {
    // 23:30 UTC is already 01:30 the next day in Vilnius (UTC+2 in November)
    expect(serviceDateFor("Europe/Vilnius", new Date("2026-11-05T23:30:00Z"))).toBe("2026-11-06");
    // and still the same evening in Paris (UTC+1)
    expect(serviceDateFor("Europe/Paris", new Date("2026-11-05T22:30:00Z"))).toBe("2026-11-05");
  });

  it("follows summer time", () => {
    // Vilnius is UTC+3 in July: 21:30 UTC is 00:30 the next day
    expect(serviceDateFor("Europe/Vilnius", new Date("2026-07-10T21:30:00Z"))).toBe("2026-07-11");
  });

  it("refuses an unknown time zone instead of guessing", () => {
    expect(() => serviceDateFor("Mars/Olympus", new Date())).toThrow();
  });
});
