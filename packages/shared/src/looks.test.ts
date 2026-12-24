import { describe, expect, it } from "vitest";
import { lookSchema } from "./looks.ts";

describe("lookSchema", () => {
  it("keeps the dish and the colour with something else", () => {
    expect(lookSchema.parse({ foodKind: "other", dish: " Falafel ", tint: "noodles" })).toEqual({
      foodKind: "other",
      dish: "Falafel",
      tint: "noodles",
    });
    expect(lookSchema.parse({ foodKind: "other", dish: "" })).toEqual({
      foodKind: "other",
      dish: null,
      tint: "other",
    });
  });

  it("drops them with any other kind", () => {
    expect(lookSchema.parse({ foodKind: "pizza", dish: "Falafel", tint: "donut" })).toEqual({
      foodKind: "pizza",
      dish: null,
      tint: null,
    });
  });

  it.each([
    { foodKind: "soup" },
    { foodKind: "other", tint: "#C8F031" },
    { foodKind: "other", dish: "x".repeat(25) },
    {},
  ])("refuses %j", (look) => {
    expect(lookSchema.safeParse(look).success).toBe(false);
  });
});
