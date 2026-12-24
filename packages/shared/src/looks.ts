import { z } from "zod";
import { plainLine } from "./plain-line.ts";

/** What a restaurant cooks: its area on ORDORAGO takes that look (decision 62). */
export const FOOD_KINDS = [
  "burger",
  "kebab",
  "pizza",
  "chicken",
  "sushi",
  "noodles",
  "tacos",
  "bakery",
  "donut",
  "cafe",
  "ice",
  "other",
] as const;
export type FoodKind = (typeof FOOD_KINDS)[number];

/** Colours offered with "Something else", each named after the look it comes from. */
export const TINTS = ["other", "kebab", "sushi", "noodles", "burger", "donut"] as const;
export type Tint = (typeof TINTS)[number];

export interface Look {
  foodKind: FoodKind;
  /** The dish an owner typed, only with "other". */
  dish: string | null;
  /** The colour they picked, only with "other". */
  tint: Tint | null;
}

export const DISH_MAX = 24;

/** A dish and a colour belong to "other" only: with any other kind they are dropped. */
export const lookSchema = z
  .object({
    foodKind: z.enum(FOOD_KINDS),
    dish: plainLine(DISH_MAX).nullish(),
    tint: z.enum(TINTS).nullish(),
  })
  .transform(({ foodKind, dish, tint }): Look =>
    foodKind === "other"
      ? { foodKind, dish: dish || null, tint: tint ?? "other" }
      : { foodKind, dish: null, tint: null },
  );
