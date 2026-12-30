// The restaurant's own shop as SVG text: its sign is the restaurant's name, its colours and the
// dish in the window are what they cook (decision 62). Text, not React, because the customer
// page has none (decision 31); Shop.tsx draws the same one on the owner's pages.
import { escapeHtml } from "@/customer/view";
import { signLines, type Drawn } from "./look";

const WINDOW_LIT = "#ffd98a";
const PAPER = "#ffffff";

const words = (x: number, y: number, size: number, fill: string, text: string) =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="middle" class="font-display font-bold">${escapeHtml(text)}</text>`;

const HOUSES =
  "M0 480V214h84v-40h76v306zM160 480V110l58-46 58 46v370zM276 480V196h92v284zM368 480V150h104v330zM472 480V236l64-44 64 44v244z";
const LIT = [
  [24, 236],
  [52, 236],
  [104, 200],
  [132, 200],
  [192, 128],
  [224, 128],
  [192, 160],
  [224, 160],
  [298, 216],
  [330, 216],
  [392, 172],
  [428, 172],
  [392, 204],
  [428, 204],
  [506, 240],
  [540, 240],
] as const;

/** The street behind the shop, in the shop's own colours; on a 600 by 480 canvas. */
export const streetArt = (look: Drawn) =>
  `<g fill="${look.ink}" opacity=".1"><circle cx="452" cy="104" r="46"/><path d="${HOUSES}"/></g><g fill="${look.card}" opacity=".75">${LIT.map(([x, y]) => `<rect x="${x}" y="${y}" width="15" height="20" rx="3"/>`).join("")}</g>`;

/**
 * Where the dishes stand in the window: x, y, width. The first is the biggest and the only one
 * that moves; up to four others stand beside it, all on the same shelf.
 */
function inWindow(others: number): (readonly [number, number, number])[] {
  if (others === 0) return [[82, 172, 136]];
  if (others === 1)
    return [
      [60, 184, 118],
      [168, 216, 72],
    ];
  const small = [
    [156, 233, 42],
    [198, 233, 42],
    [156, 190, 42],
    [198, 190, 42],
  ] as const;
  return [[60, 196, 100], ...small.slice(0, others)];
}

/** The shop on a 400 by 300 canvas. `openWord`: on the door, while it is open for orders. */
export function shopArt(look: Drawn, name: string, openWord?: string): string {
  const dark = look.kind === "cafe";
  const wall = dark ? "#fff0f3" : look.plate;
  const sign = dark ? look.plate : look.sign;
  const onSign = dark ? look.sign : look.plate;
  const { lines, size } = signLines(name);
  const first = 72 + size * 0.35 - ((lines.length - 1) * size * 1.08) / 2;
  const dishes = inWindow(look.more.length)
    .map(([x, y, w], i) => {
      const dish = i === 0 ? look : look.more[i - 1];
      return dish
        ? `<svg x="${x}" y="${y - (dark ? 2 : 0)}" width="${w}" height="${w * 0.691}"><svg class="dish${i === 0 ? " dish-moving" : ""}" viewBox="0 0 190 170">${dish.art}</svg></svg>`
        : "";
    })
    .join("");
  const awning = Array.from(
    { length: 10 },
    (_, i) =>
      `<path d="M${36 + i * 32.8} 112h32.8v34a16.4 13 0 0 1-32.8 0z" fill="${i % 2 ? PAPER : sign}"/>`,
  ).join("");
  return [
    `<path d="M0 286h400v14H0z" fill="${sign}"/>`,
    `<path d="M40 40a12 12 0 0 1 12-12h296a12 12 0 0 1 12 12v248H40z" fill="${wall}"/>`,
    `<rect x="54" y="44" width="292" height="56" rx="14" fill="${sign}"/>`,
    ...lines.map((line, i) => words(200, first + i * size * 1.08, size, onSign, line)),
    `<rect x="58" y="168" width="184" height="98" rx="12" fill="${dark ? look.plate : WINDOW_LIT}"/>`,
    dishes,
    `<rect x="50" y="262" width="200" height="12" rx="6" fill="${sign}"/>`,
    `<path d="M264 288V180a12 12 0 0 1 12-12h58a12 12 0 0 1 12 12v108z" fill="${sign}"/>`,
    `<rect x="276" y="180" width="58" height="62" rx="8" fill="${dark ? "#fbd3db" : WINDOW_LIT}"/>`,
    openWord
      ? `<rect x="279" y="198" width="52" height="24" rx="6" fill="${PAPER}"/>${words(305, 215, Math.min(14, 78 / openWord.length), "#14161f", openWord)}`
      : "",
    `<circle cx="332" cy="256" r="5" fill="${onSign}"/>`,
    look.kind === "other" && look.dish
      ? `<rect x="58" y="244" width="184" height="32" rx="9" fill="${PAPER}"/>${words(150, 266, Math.min(19, 290 / [...look.dish].length), "#14161f", look.dish)}`
      : "",
    awning,
    `<path d="M30 106h340v10H30z" fill="${sign}"/>`,
  ].join("");
}
