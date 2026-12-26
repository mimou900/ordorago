import { describe, expect, it } from "vitest";
import { hereSchema, isInside, metresBetween, placeSchema } from "./place.ts";

const counter = { lat: 54.68916, lng: 25.2798 };
/** This many metres north of the counter. */
const away = (m: number, accuracy = 0) => ({
  ...counter,
  lat: counter.lat + m / 111_195,
  accuracy,
});

describe("only inside my restaurant", () => {
  it("measures metres", () => {
    expect(metresBetween(counter, away(100))).toBeCloseTo(100, 0);
    // Vilnius to Paris
    expect(metresBetween(counter, { lat: 48.8566, lng: 2.3522 }) / 1000).toBeCloseTo(1700, -2);
    expect(metresBetween({ lat: 0, lng: 179.999 }, { lat: 0, lng: -179.999 })).toBeLessThan(300);
  });

  it.each([
    ["at the counter", away(5), true],
    ["on the terrace", away(140), true],
    ["indoors, unsure", away(260, 120), true],
    ["at home, two streets away", away(400, 20), false],
    ["at home, saying it is very unsure", away(400, 50_000), false],
  ])("%s", (_name, here, inside) => expect(isInside(counter, here)).toBe(inside));

  it("keeps about a metre, and refuses what is not on Earth", () => {
    expect(placeSchema.parse({ lat: 54.689161234, lng: 25.27980456 })).toEqual({
      lat: 54.68916,
      lng: 25.2798,
    });
    expect(placeSchema.safeParse({ lat: 91, lng: 0 }).success).toBe(false);
    expect(hereSchema.safeParse({ lat: 1, lng: 1, accuracy: -1 }).success).toBe(false);
  });
});
