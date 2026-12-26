import { describe, expect, it } from "vitest";
import { LOGO_MAX_BYTES, plainLogo } from "./logo.ts";

const chunk = (type: string, data: number[] = []) => [
  ...[24, 16, 8, 0].map((s) => (data.length >>> s) & 255),
  ...[...type].map((c) => c.charCodeAt(0)),
  ...data,
  0,
  0,
  0,
  0,
];
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const size = (n: number) => [0, 0, n >> 8, n & 255];
const head = (side = 256) => chunk("IHDR", [...size(side), ...size(side), 8, 6, 0, 0, 0]);
const png = (...parts: number[][]) => Uint8Array.from([...SIGNATURE, ...parts.flat()]);
const rest = [...chunk("IDAT", [1, 2, 3]), ...chunk("IEND")];
const good = png(head(), rest);

describe("a logo", () => {
  it("is one square PNG of our size", () => expect(plainLogo(good)).toEqual(good));

  it("keeps the picture and leaves words, places and anything after it behind", () => {
    const words = png(
      head(),
      chunk("tEXt", [60, 62]),
      chunk("eXIf", [1, 2]),
      chunk("IDAT", [1, 2, 3]),
      chunk("IEND"),
    );
    expect(plainLogo(Uint8Array.from([...words, 60, 104, 116, 109, 108, 62]))).toEqual(good);
  });

  it("keeps its colours", () => {
    const colours = png(head(), chunk("PLTE", [1, 2, 3]), chunk("tRNS", [0]), rest);
    expect(plainLogo(colours)).toEqual(colours);
  });

  it.each([
    ["another size", png(head(512), chunk("IDAT", [1]), chunk("IEND"))],
    ["no picture in it", png(head(), chunk("tEXt", [1]), chunk("IEND"))],
    ["two beginnings", png(head(), head(), chunk("IDAT", [1]), chunk("IEND"))],
    ["more colours than fit", png(head(), chunk("PLTE", Array<number>(771).fill(1)), rest)],
    ["words as a colour setting", png(head(), chunk("gAMA", [60, 104, 116, 109, 108]), rest)],
    ["two lists of colours", png(head(), chunk("PLTE", [1, 2, 3]), chunk("PLTE", [1, 2, 3]), rest)],
    ["cut short", good.subarray(0, -6)],
    ["a page", new TextEncoder().encode(`<svg onload="alert(1)">${" ".repeat(60)}</svg>`)],
    ["too heavy", png(head(), chunk("IDAT", Array<number>(LOGO_MAX_BYTES).fill(1)), chunk("IEND"))],
    ["nothing", new Uint8Array()],
  ])("is not: %s", (_name, bytes) => expect(plainLogo(bytes)).toBeNull());
});
