import { describe, expect, it } from "vitest";
import { PALETTES } from "./dishes";
import { draw, signLines } from "./look";

describe("the look of a restaurant", () => {
  it("something else keeps the covered dish in the colour the owner picked", () => {
    const drawn = draw({ foodKind: "other", dish: "Falafel", tint: "noodles" });
    expect(drawn).toMatchObject({ ...PALETTES.noodles, dish: "Falafel", kind: "other" });
    expect(drawn.art).toBe(draw(null).art);
  });

  it("nothing chosen, or an answer from an older server, still draws a shop", () => {
    expect(draw(null)).toEqual(draw(undefined));
    expect(draw(null).card).toBe(PALETTES.other.card);
  });

  // WCAG 1.4.3: words on every shop colour
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m) as [number, number];
    return (x + 0.05) / (y + 0.05);
  };
  it.each(Object.entries(PALETTES))("%s: its words and its sign can be read", (_kind, p) => {
    expect(contrast(p.card, p.ink)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.sign, p.plate)).toBeGreaterThanOrEqual(4.5);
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
