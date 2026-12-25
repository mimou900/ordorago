import { describe, expect, it } from "vitest";
import {
  addressKey,
  branchPrice,
  companyKey,
  planState,
  priceOf,
  PRICES,
  sameRestaurant,
  TERMS,
  trialEnd,
} from "./plan.ts";

const now = new Date("2026-12-25T12:00:00Z");
const days = (n: number) => new Date(now.getTime() + n * 24 * 60 * 60 * 1000);

describe("planState", () => {
  it("starts with 30 free days", () => {
    expect(planState({ plan: "trial", trialEndsAt: trialEnd(now) }, now)).toEqual({
      plan: "trial",
      daysLeft: 30,
      trialOver: false,
      limit: { orders: 100, per: "day" },
    });
  });

  it("counts the last hours as a day", () => {
    expect(planState({ plan: "trial", trialEndsAt: days(0.1) }, now).daysLeft).toBe(1);
  });

  it("is Free once the free days have ended", () => {
    expect(planState({ plan: "trial", trialEndsAt: days(0) }, now)).toEqual({
      plan: "free",
      daysLeft: null,
      trialOver: true,
      limit: { orders: 300, per: "month" },
    });
  });

  it("has no limit for the pilot, for Personalised and before approval", () => {
    for (const plan of ["pilot", "own", "new"]) {
      expect(planState({ plan, trialEndsAt: null }, now).limit).toBeNull();
    }
  });

  it("keeps a chosen plan after the trial, and reads an unknown one as Free", () => {
    expect(planState({ plan: "pro", trialEndsAt: days(-3) }, now)).toMatchObject({
      plan: "pro",
      trialOver: false,
    });
    expect(planState({ plan: "gold", trialEndsAt: null }, now).plan).toBe("free");
  });
});

describe("prices", () => {
  it("adds up what is paid first and what follows", () => {
    expect(priceOf("pro", "two-years")).toEqual({ first: 456, months: 27, thenYear: 348, once: 0 });
    expect(priceOf("own", "month")).toEqual({ first: 99, months: 1, thenYear: null, once: 290 });
    expect(priceOf("own", "year")).toMatchObject({ first: 948, once: 0 });
  });
});

describe("the same restaurant", () => {
  it("knows a company number written another way", () => {
    expect(companyKey("LT", "LT 123456789")).toBe(companyKey("LT", "123-456-789"));
    expect(companyKey("LT", "UAB 123456789")).toBe(companyKey("LT", "123456789"));
    const siren = companyKey("FR", "732 829 320");
    expect(companyKey("FR", "SAS 732829320")).toBe(siren);
    expect(companyKey("FR", "FR44732829320")).toBe(siren);
    expect(companyKey("FR", "732 829 320 00074")).toBe(siren);
  });

  it("sees through full-width digits and invisible characters", () => {
    const real = companyKey("LT", "123456789");
    expect(companyKey("LT", "\uFF11\uFF12\uFF13\uFF14\uFF15\uFF16\uFF17\uFF18\uFF19")).toBe(real);
    expect(companyKey("LT", "L\u200BT123\u200D456789")).toBe(real);
    expect(addressKey("Pil\u00ADies g. 3, Vilnius")).toBe(addressKey("Pilies g. 3, Vilnius"));
  });

  it("takes 10% off for branches, and 20% from five", () => {
    for (const term of TERMS) {
      expect(branchPrice(term, 4)).toBe(PRICES.multi[term]);
      expect(PRICES.multi[term]).toBe(Math.round(PRICES.pro[term] * 0.9));
    }
    expect(branchPrice("month", 5)).toBe(31);
    expect(priceOf("multi", "two-years", 3)).toEqual({
      first: 1224,
      months: 27,
      thenYear: 936,
      once: 0,
    });
  });

  it("knows an address written another way", () => {
    expect(addressKey("Užupio g. 12, LT-01203 Vilnius")).toBe(addressKey("Vilnius, Uzupio 12"));
    expect(addressKey("Užupio g. 12, Vilnius")).not.toBe(addressKey("Užupio g. 14, Vilnius"));
  });

  it("never matches on nothing", () => {
    const empty = { country: "LT", companyNumber: null, address: null };
    expect(sameRestaurant(empty, empty)).toBe(false);
    expect(companyKey("LT", "n/a")).toBeNull();
    // What strangers type when they have none must not make them one restaurant
    expect(companyKey("LT", "Neturiu")).toBeNull();
    expect(companyKey("DE", "unknown")).toBeNull();
    expect(addressKey("Vilnius")).toBeNull();
  });

  it("needs the same country, then the company or the address", () => {
    const a = { country: "LT", companyNumber: "123456789", address: "Pilies g. 3, Vilnius" };
    expect(sameRestaurant(a, { ...a, address: "Laisvės al. 9, Kaunas" })).toBe(true);
    expect(sameRestaurant(a, { ...a, companyNumber: null })).toBe(true);
    expect(sameRestaurant(a, { ...a, country: "LV" })).toBe(false);
    expect(
      sameRestaurant(a, {
        country: "LT",
        companyNumber: "987654321",
        address: "Kauno g. 3, Alytus",
      }),
    ).toBe(false);
  });
});
