import { foodOf } from "@ordorago/shared/foods";
import { describe, expect, it } from "vitest";
import { draw, signLines } from "./look";

describe("the look of a restaurant", () => {
  it("something else keeps the covered dish in the colour the owner picked", () => {
    const drawn = draw({ foodKind: "other", also: [], dish: "Falafel", tint: "noodles" });
    expect(drawn).toMatchObject({
      card: foodOf("noodles").card,
      sign: foodOf("noodles").sign,
      dish: "Falafel",
      kind: "other",
    });
    expect(drawn.art).toBe(draw(null).art);
  });

  it("nothing chosen, or an answer from an older server, still draws a shop", () => {
    expect(draw(null)).toEqual(draw(undefined));
    // From before several foods: no list at all
    expect(draw({ foodKind: "pizza", dish: null, tint: null }).more).toEqual([]);
    expect(draw(null).card).toBe(foodOf("other").card);
  });

  it("several foods: the first gives the colour, the others stand beside it", () => {
    const drawn = draw({ foodKind: "pizza", also: ["burger", "ice"], dish: null, tint: null });
    expect(drawn.card).toBe(foodOf("pizza").card);
    expect(drawn.more).toEqual([
      { kind: "burger", art: foodOf("burger").art },
      { kind: "ice", art: foodOf("ice").art },
    ]);
  });
});

describe("the name on the sign", () => {
  it("a short name is one big line", () => {
    expect(signLines(" Olive ")).toEqual({ lines: ["Olive"], size: 34 });
  });

  it("a long name splits near its middle", () => {
    const { lines, size } = signLines("Kebabinė Užupis ir draugai");
    expect(lines).toEqual(["Kebabinė Užupis", "ir draugai"]);
    expect(size).toBe(22);
  });

  it("the longest names are cut, and never wider than the sign", () => {
    for (const name of ["W".repeat(120), `${"Labai ".repeat(19)}ilgas`]) {
      const { lines, size } = signLines(name);
      expect(lines.length).toBeLessThanOrEqual(2);
      for (const line of lines) expect([...line].length * 0.6 * size).toBeLessThanOrEqual(264.01);
      expect(size).toBeGreaterThan(15);
    }
  });
});
