import { describe, expect, it } from "vitest";
import { FOODS, FOOD_KINDS, foodName, foodOf, type Food } from "./foods.ts";
import { PILOT_LIVE_LOCALES } from "./locales.ts";

const HEX = /^#[0-9A-F]{6}$/;
const light = (hex: string) =>
  [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * ([0.2126, 0.7152, 0.0722][i] as number), 0);
const contrast = (a: string, b: string) => {
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

// docs/foods.md: one entry is all a new food needs, so this is where a missing piece shows
describe.each(FOODS as readonly Food[])("the food $id", (food) => {
  it("has an id that can be stored", () => {
    expect(food.id).toMatch(/^[a-z]{2,20}$/);
  });
  it("has a name in every live language", () => {
    for (const locale of PILOT_LIVE_LOCALES) {
      expect(food.names[locale]?.trim(), `${food.id} has no name in ${locale}`).toBeTruthy();
      expect([...(food.names[locale] ?? "")].length).toBeLessThanOrEqual(24);
    }
  });
  it("has four colours, and words that can be read on its card", () => {
    for (const colour of [food.card, food.ink, food.plate, food.sign]) {
      expect(colour).toMatch(HEX);
      expect(colour).not.toBe("#C8F031");
    }
    expect(contrast(food.card, food.ink)).toBeGreaterThanOrEqual(4.5);
    // The name on the shop front
    expect(contrast(food.sign, food.plate)).toBeGreaterThanOrEqual(4.5);
  });
  it("has a picture made of shapes only", () => {
    expect(food.art.startsWith("<")).toBe(true);
    expect(food.art).not.toMatch(/<(script|text|image|foreignObject|use|a)\b|\bon\w+=|href|url\(/i);
    expect(food.art.toUpperCase()).not.toContain("#C8F031");
  });
});

it("lists each food once, with Something else last", () => {
  expect(new Set(FOOD_KINDS).size).toBe(FOODS.length);
  expect(FOOD_KINDS.at(-1)).toBe("other");
});

it("speaks English where a language has no name yet", () => {
  expect(foodName(foodOf("cafe"), "fr")).toBe("Café");
  expect(foodName(foodOf("cafe"), "pl")).toBe("Coffee");
});
