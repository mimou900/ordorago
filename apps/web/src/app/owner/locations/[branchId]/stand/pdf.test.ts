import { expect, it } from "vitest";
import { qrDots } from "@/lib/qr";
import { posterPdf } from "./pdf";
import { SIZES } from "./poster";

const qr = { ...qrDots("https://app.ordorago.com/r/demqr234"), x: 20, y: 60, side: 60 };
const make = (bleed: boolean) => {
  const { w, h } = SIZES.a6;
  const file = posterPdf({
    jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
    pixels: { w: 1240, h: 1748 },
    trim: { w, h },
    bleed,
    qr,
    title: "Kebabinė „Žuvėdra“",
  });
  return new TextDecoder("latin1").decode(file);
};

it("is a PDF whose table of contents points at the real places", () => {
  const pdf = make(false);
  expect(pdf.startsWith("%PDF-1.4")).toBe(true);
  const start = Number(/startxref\n(\d+)/.exec(pdf)?.[1]);
  expect(pdf.slice(start, start + 4)).toBe("xref");
  const offsets = [...pdf.slice(start).matchAll(/^(\d{10}) 00000 n/gm)].map((m) => Number(m[1]));
  expect(offsets).toHaveLength(6);
  offsets.forEach((at, i) => expect(pdf.slice(at).startsWith(`${i + 1} 0 obj`)).toBe(true));
});

it("draws every dot of the code as a shape, in pure black", () => {
  const pdf = make(false);
  expect(pdf).toContain("0 0 0 1 k");
  expect(pdf.match(/ re$/gm)).toHaveLength(qr.path.match(/M/g)?.length ?? 0);
});

it("gives a print shop 3 mm past the cut on every side, and says where the cut is", () => {
  const box = (pdf: string, name: string) =>
    new RegExp(`/${name} \\[([^\\]]+)\\]`)
      .exec(pdf)?.[1]
      ?.split(" ")
      .map((pt) => Math.round((Number(pt) * 254) / 72) / 10);
  expect(box(make(true), "MediaBox")).toEqual([0, 0, 111, 154]);
  expect(box(make(true), "TrimBox")).toEqual([3, 3, 108, 151]);
  expect(box(make(false), "MediaBox")).toEqual([0, 0, 105, 148]);
});
