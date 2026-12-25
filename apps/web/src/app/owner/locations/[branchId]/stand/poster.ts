// The paper an owner puts on the counter or the wall: four designs, any size. One drawing serves
// the preview, the printer, the picture and the PDF, so what they see is what comes out.
// Everything is measured in millimetres. No lime on paper: nothing is ready there (rule 8).
import type { Drawn } from "@/owner/look";
import { signLines } from "@/owner/look";

export const DESIGNS = ["colour", "front", "night", "white"] as const;
export type Design = (typeof DESIGNS)[number];

/** Trimmed size in millimetres, and how many dots each takes: a print shop asks for 300. */
export const SIZES = {
  a6: { w: 105, h: 148, dpi: 300 },
  a5: { w: 148, h: 210, dpi: 300 },
  a4: { w: 210, h: 297, dpi: 300 },
  // Read from further away, and an iPhone can't hold a bigger picture than 16 megapixels
  a3: { w: 297, h: 420, dpi: 220 },
  sticker: { w: 100, h: 100, dpi: 300 },
} as const;
export type Size = keyof typeof SIZES;

/** Colour that goes past the cut, so a slightly crooked cut leaves no white edge. */
export const BLEED = 3;

export interface PosterText {
  name: string;
  /** What to do, in the restaurant's language; then the second one, if it has one. */
  scan: string;
  scan2: string | null;
  rings: string;
  rings2: string | null;
  noApp: string;
  link: string;
}
export interface QrDots {
  /** Dots on a side, with the quiet zone around them. */
  count: number;
  path: string;
}
export interface Box {
  x: number;
  y: number;
  side: number;
}
/** Where the QR code stands, in millimetres from the trimmed corner. */
export interface Placed {
  qr: Box;
}

const INK = "#14161F";
const PEARL = "#F6F4EE";
const PAPER = "#FFFFFF";

type Ctx = CanvasRenderingContext2D;

export interface Fonts {
  display: string;
  ui: string;
}

/** Words in lines no wider than `width`, as big as `max` allows on at most `most` lines. */
function fit(
  ctx: Ctx,
  text: string,
  font: (size: number) => string,
  width: number,
  max: number,
  most: number,
) {
  const words = text.split(/\s+/).filter(Boolean);
  const wrap = (within: number) => {
    const lines: string[] = [];
    for (const word of words) {
      const longer = lines.length ? `${lines.at(-1)} ${word}` : word;
      if (lines.length && ctx.measureText(longer).width <= within) lines[lines.length - 1] = longer;
      else lines.push(word);
    }
    return lines;
  };
  for (let size = max; ; size *= 0.94) {
    ctx.font = font(size);
    let lines = wrap(width);
    // Lines of about the same length: no word left alone on the last one
    for (let within = width * 0.95; lines.length > 1 && within > width * 0.4; within *= 0.95) {
      const even = wrap(within);
      if (even.length > lines.length) break;
      lines = even;
    }
    const fits = lines.length <= most && lines.every((l) => ctx.measureText(l).width <= width);
    if (fits || size < max * 0.2) return { size, lines };
  }
}

function round(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

/**
 * Draws one paper. `ctx` is already scaled to millimetres with 0,0 on the trimmed corner; the
 * background runs `BLEED` past it. Without `qr` its white card stays empty: a PDF draws the
 * code itself, as shapes that stay sharp at any size.
 */
export function drawPoster(
  ctx: Ctx,
  design: Design,
  size: Size,
  look: Drawn,
  text: PosterText,
  dish: CanvasImageSource | null,
  fonts: Fonts,
  qr: QrDots | null,
): Placed {
  const { w, h } = SIZES[size];
  const square = w === h;
  /** A6 is drawn as is; bigger papers are the same drawing, larger. */
  const u = Math.min(w / 105, h / 148);
  const cafe = look.kind === "cafe";
  const display = (s: number) => `700 ${s}px ${fonts.display}`;
  const ui = (s: number) => `600 ${s}px ${fonts.ui}`;
  const back = {
    colour: look.card,
    front: cafe ? "#FFF0F3" : look.plate,
    night: INK,
    white: PAPER,
  };
  const front = { colour: look.ink, front: INK, night: PEARL, white: INK }[design];

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = back[design];
  ctx.fillRect(-BLEED, -BLEED, w + BLEED * 2, h + BLEED * 2);

  const say = (
    words: string,
    font: (s: number) => string,
    x: number,
    y: number,
    width: number,
    max: number,
    most: number,
    colour: string,
  ) => {
    const { size: s, lines } = fit(ctx, words, font, width, max, most);
    ctx.fillStyle = colour;
    lines.forEach((line, i) => ctx.fillText(line, x, y + s * 0.78 + i * s * 1.12));
    return y + s * (0.78 + (lines.length - 1) * 1.12 + 0.26);
  };

  /** The white card with the code; the dish sits on its corner. */
  const card = (x: number, y: number, side: number, edge: string | null): Box => {
    round(ctx, x, y, side, side, side * 0.09, PAPER);
    if (edge) {
      ctx.lineWidth = 0.9 * u;
      ctx.strokeStyle = edge;
      ctx.stroke();
    }
    const pad = side * 0.035;
    const box = { x: x + pad, y: y + pad, side: side - pad * 2 };
    if (qr) {
      ctx.save();
      ctx.translate(box.x, box.y);
      ctx.scale(box.side / qr.count, box.side / qr.count);
      ctx.fillStyle = "#000";
      ctx.fill(new Path2D(qr.path));
      ctx.restore();
    }
    return box;
  };
  const plate = (cx: number, cy: number, r: number, ring: string) => {
    if (!dish) return;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = look.plate;
    ctx.fill();
    ctx.lineWidth = r * 0.12;
    ctx.strokeStyle = ring;
    ctx.stroke();
    const dw = r * 1.38;
    ctx.drawImage(dish, cx - dw / 2, cy - (dw * 170) / 190 / 2, dw, (dw * 170) / 190);
  };
  const mark = (y: number, colour: string) => {
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = colour;
    ctx.font = ui(2.7 * u);
    ctx.fillText(`${text.noApp} · ${text.link}`, w / 2, y);
    ctx.globalAlpha = 1;
  };

  const m = 9 * u;
  if (square) {
    // A sticker: the name, the code, one line. Nothing else fits at arm's length
    const top = say(text.name, display, w / 2, 6, w - 16, 8.5, 1, front);
    const side = 66;
    const y = Math.max(top + 1.5, 17);
    const box = card(
      (w - side) / 2,
      y,
      side,
      design === "white" || design === "front" ? look.card : null,
    );
    say(text.scan, display, w / 2, y + side + 3, w - 14, 7, 1, front);
    return { qr: box };
  }

  if (design === "front") {
    // Their shop front: awning, sign, and the code in the window
    const sign = cafe ? look.plate : look.sign;
    const onSign = cafe ? look.sign : look.plate;
    round(ctx, -BLEED, -BLEED, w + BLEED * 2, 32 * u + BLEED, 0, sign);
    const { lines } = signLines(text.name);
    const s = Math.min(
      ...lines.map((l) => fit(ctx, l, display, w - m * 2, 11 * u, 1).size),
      (lines.length > 1 ? 9 : 11) * u,
    );
    ctx.font = display(s);
    ctx.fillStyle = onSign;
    lines.forEach((line, i) =>
      ctx.fillText(line, w / 2, 16 * u + s * 0.35 + (i - (lines.length - 1) / 2) * s * 1.1),
    );
    const n = 9;
    const stripe = (w + BLEED * 2) / n;
    for (let i = 0; i < n; i += 1) {
      const x = -BLEED + i * stripe;
      ctx.beginPath();
      ctx.moveTo(x, 32 * u);
      ctx.lineTo(x + stripe, 32 * u);
      ctx.lineTo(x + stripe, 40 * u);
      ctx.ellipse(x + stripe / 2, 40 * u, stripe / 2, 5 * u, 0, 0, Math.PI);
      ctx.closePath();
      ctx.fillStyle = i % 2 ? PAPER : look.card;
      ctx.fill();
    }
    let y = say(text.scan, display, w / 2, 50 * u, w - m * 2, 8.6 * u, 2, front);
    if (text.scan2) y = say(text.scan2, ui, w / 2, y + 1.4 * u, w - m * 2, 4 * u, 1, front);
    const side = Math.min(62 * u, h - 21 * u - (y + 3 * u));
    const top = y + 3 * u + (h - 21 * u - (y + 3 * u) - side) / 2;
    const box = card((w - side) / 2, top, side, sign);
    // On the corner, past the quiet zone: it never touches the code
    plate(w / 2 + side / 2 + 2 * u, top + side + 0.5 * u, 10 * u, sign);
    mark(h - 5.5 * u, front);
    return { qr: box };
  }

  if (design === "colour") {
    // A big plate of theirs coming in from the top
    if (dish) {
      ctx.beginPath();
      ctx.arc(w / 2, 6 * u, 36 * u, 0, Math.PI * 2);
      ctx.fillStyle = look.plate;
      ctx.fill();
      const dw = 40 * u;
      ctx.drawImage(dish, (w - dw) / 2, 1 * u, dw, (dw * 170) / 190);
    }
    let y = say(text.name, display, w / 2, 46 * u, w - m * 2, 9.4 * u, 1, front);
    y = say(text.scan, ui, w / 2, y + 0.8 * u, w - m * 2, 4.9 * u, 2, front);
    if (text.scan2) y = say(text.scan2, ui, w / 2, y + 0.6 * u, w - m * 2, 3.7 * u, 1, front);
    const side = Math.min(64 * u, h - 13 * u - (y + 3 * u));
    const top = y + (h - 10.5 * u - y - side) / 2;
    const box = card((w - side) / 2, top, side, null);
    mark(h - 5 * u, front);
    return { qr: box };
  }

  // "night" and "white": the words do the work, the code is as big as the paper allows
  let y = say(text.scan, display, w / 2, 11 * u, w - m * 2, 12.5 * u, 3, front);
  if (text.scan2) y = say(text.scan2, ui, w / 2, y + 1.6 * u, w - m * 2, 4.4 * u, 2, front);
  const foot = h - 27 * u;
  const badge = dish ? 9 * u : 0;
  const room = y + 3 * u + badge * 1.6;
  const side = Math.min(70 * u, foot - room);
  const top = room + (foot - room - side) / 2;
  const box = card((w - side) / 2, top, side, design === "white" ? INK : null);
  plate(w / 2, top - badge * 0.55, badge, back[design]);
  const name = say(text.name, display, w / 2, foot + 2.5 * u, w - m * 2, 7 * u, 1, front);
  say(text.rings, ui, w / 2, name + 0.4 * u, w - m * 2, 3.8 * u, 1, front);
  mark(h - 5 * u, front);
  return { qr: box };
}
