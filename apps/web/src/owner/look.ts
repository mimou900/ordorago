import { foodOf, type Food, type FoodKind } from "@ordorago/shared/foods";
import type { Look } from "@ordorago/shared/looks";
import type { CSSProperties } from "react";

export type Palette = Pick<Food, "card" | "ink" | "plate" | "sign">;

/** Until the owner has said what they cook: the covered dish. */
const NOT_CHOSEN: Look = { foodKind: "other", also: [], dish: null, tint: "other" };

export interface Drawn extends Palette {
  kind: FoodKind;
  art: string;
  /** The other foods they sell, beside the first one in the window. */
  more: { kind: FoodKind; art: string }[];
  /** What "Something else" makes, on a small sign in the window. */
  dish: string | null;
}

/** "Something else" keeps the covered dish and takes the colour the owner picked. */
export function draw(look: Look | null | undefined): Drawn {
  const { foodKind, also = [], dish, tint } = look ?? NOT_CHOSEN;
  const colours = foodKind === "other" ? (tint ?? "other") : foodKind;
  const { card, ink, plate, sign } = foodOf(colours);
  return {
    card,
    ink,
    plate,
    sign,
    kind: foodKind,
    art: foodOf(foodKind).art,
    more: also.map((kind) => ({ kind, art: foodOf(kind).art })),
    dish,
  };
}

/** Buttons take the shop's colour when white words read well on it, and stay Pearl or Ink if not. */
export const paletteStyle = (p: Palette) =>
  ({
    "--shop-card": p.card,
    "--shop-ink": p.ink,
    "--shop-plate": p.plate,
    ...(p.ink === "#FFFFFF" ? { "--shop-go": p.card, "--shop-go-ink": p.ink } : {}),
  }) as CSSProperties;

/** Outfit's bold letters are this wide on average, as a share of their height. */
const LETTER = 0.6;

/** The name on the sign: one line, or two when that keeps it readable; "…" when it can't fit. */
export function signLines(name: string, width = 264, maxSize = 34) {
  const letters = [...name.trim()];
  const text = letters.join("");
  const size = (longest: number, max: number) =>
    Math.min(max, width / (Math.max(longest, 1) * LETTER));
  if (letters.length <= 18) return { lines: [text], size: size(letters.length, maxSize) };
  // Split at the space nearest the middle
  const spaces = letters.flatMap((c, i) => (c === " " ? [i] : []));
  const middle = letters.length / 2;
  const at = spaces.reduce<number | undefined>(
    (best, i) => (best === undefined || Math.abs(i - middle) < Math.abs(best - middle) ? i : best),
    undefined,
  );
  const clip = (line: string[]) =>
    line.length > 26 ? `${line.slice(0, 25).join("").trimEnd()}…` : line.join("");
  const lines =
    at === undefined ? [clip(letters)] : [clip(letters.slice(0, at)), clip(letters.slice(at + 1))];
  return {
    lines,
    size: size(Math.max(...lines.map((l) => [...l].length)), lines.length > 1 ? 22 : maxSize),
  };
}
