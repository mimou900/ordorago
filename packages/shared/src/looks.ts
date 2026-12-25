import { z } from "zod";
import { FOOD_KINDS, type FoodKind } from "./foods.ts";
import { plainLine } from "./plain-line.ts";

export type { FoodKind };

/** Colours offered with "Something else", each named after the look it comes from. */
export const TINTS = ["other", "kebab", "sushi", "noodles", "burger", "donut"] as const;
export type Tint = (typeof TINTS)[number];

export interface Look {
  /** What they sell first: its colour is the shop's, its dish stands in front (decision 62). */
  foodKind: FoodKind;
  /** The other foods they sell (decision 70), in the order they were tapped. */
  also?: readonly FoodKind[];
  /** The dish an owner typed, only with "other". */
  dish: string | null;
  /** The colour they picked, only with "other" first. */
  tint: Tint | null;
}

export const DISH_MAX = 24;
/** The first one and the others together. */
export const FOODS_MAX = 6;

/** Each food once. A dish belongs to "other" only, and a colour to "other" in first place. */
export const lookSchema = z
  .object({
    foodKind: z.enum(FOOD_KINDS),
    // Absent from pages and devices of before decision 70: they had one food
    also: z
      .array(z.enum(FOOD_KINDS))
      .max(FOODS_MAX - 1)
      .default([]),
    dish: plainLine(DISH_MAX).nullish(),
    tint: z.enum(TINTS).nullish(),
  })
  .transform(({ foodKind, also, dish, tint }): Look => {
    const others = [...new Set(also)].filter((k) => k !== foodKind);
    return {
      foodKind,
      also: others,
      dish: (foodKind === "other" || others.includes("other")) && dish ? dish : null,
      tint: foodKind === "other" ? (tint ?? "other") : null,
    };
  });
