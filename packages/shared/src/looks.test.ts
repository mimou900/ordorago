import { describe, expect, it } from "vitest";
import { lookSchema } from "./looks.ts";

describe("lookSchema", () => {
  it("keeps the dish and the colour with something else", () => {
    expect(lookSchema.parse({ foodKind: "other", dish: " Falafel ", tint: "noodles" })).toEqual({
      foodKind: "other",
      also: [],
      dish: "Falafel",
      tint: "noodles",
    });
    expect(lookSchema.parse({ foodKind: "other", dish: "" })).toEqual({
      foodKind: "other",
      also: [],
      dish: null,
      tint: "other",
    });
  });

  it("drops them with any other kind", () => {
    expect(lookSchema.parse({ foodKind: "pizza", dish: "Falafel", tint: "donut" })).toEqual({
      foodKind: "pizza",
      also: [],
      dish: null,
      tint: null,
    });
  });

  it("several foods: each once, the first stays first, the dish goes with something else", () => {
    expect(
      lookSchema.parse({
        foodKind: "pizza",
        also: ["burger", "pizza", "other", "burger"],
        dish: "Falafel",
        tint: "donut",
      }),
    ).toEqual({ foodKind: "pizza", also: ["burger", "other"], dish: "Falafel", tint: null });
  });

  it.each([
    { foodKind: "pizza", also: ["soup"] },
    { foodKind: "pizza", also: "burger" },
    { foodKind: "pizza", also: ["burger", "kebab", "sushi", "tacos", "ice", "cafe"] },
    { foodKind: "soup" },
    { foodKind: "other", tint: "#C8F031" },
    { foodKind: "other", dish: "x".repeat(25) },
    {},
  ])("refuses %j", (look) => {
    expect(lookSchema.safeParse(look).success).toBe(false);
  });
});
