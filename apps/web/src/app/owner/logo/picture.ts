// Any picture the owner picks, drawn on our square: on the phone itself, so the original (its
// size, its place, its script if it is an SVG) never leaves it.
import { LOGO_SIZE } from "@ordorago/shared/logo";

/** What browsers can draw. An iPhone turns its own photos into JPEG for this list. */
export const ACCEPTS = "image/png,image/jpeg,image/webp,image/svg+xml";

export interface Picked {
  draw: (zoom: number) => string;
}

/**
 * Where the picture goes. The logo is shown round: one without a background fits inside the
 * circle; one with its own background fills the square, and that colour goes on around it.
 */
export function place(width: number, height: number, ownBackground: boolean, zoom: number) {
  const across = ownBackground ? Math.max(width, height) : Math.hypot(width, height);
  const scale = (LOGO_SIZE / across) * zoom;
  const w = width * scale;
  const h = height * scale;
  return { x: (LOGO_SIZE - w) / 2, y: (LOGO_SIZE - h) / 2, w, h };
}

/** A pale logo goes on Ink, any other on white. `pixels` is RGBA. */
export function behind(pixels: Uint8ClampedArray) {
  let light = 0;
  let seen = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const alpha = pixels[i + 3] ?? 0;
    if (alpha < 128) continue;
    seen += 1;
    light +=
      0.2126 * (pixels[i] ?? 0) + 0.7152 * (pixels[i + 1] ?? 0) + 0.0722 * (pixels[i + 2] ?? 0);
  }
  return seen > 0 && light / seen > 200 ? "#14161f" : "#ffffff";
}

const square = () => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = LOGO_SIZE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no canvas");
  ctx.imageSmoothingQuality = "high";
  return { canvas, ctx };
};

/** Rejects when it is not a picture this browser can open. */
export async function open(file: File): Promise<Picked> {
  const address = URL.createObjectURL(file);
  const image = new Image();
  image.src = address;
  try {
    await image.decode();
  } finally {
    URL.revokeObjectURL(address);
  }
  // An SVG may not say its size
  const width = image.naturalWidth || LOGO_SIZE;
  const height = image.naturalHeight || LOGO_SIZE;

  const look = square();
  look.ctx.drawImage(image, 0, 0, LOGO_SIZE, LOGO_SIZE);
  const { data } = look.ctx.getImageData(0, 0, LOGO_SIZE, LOGO_SIZE);
  const inset = 2;
  const far = LOGO_SIZE - 1 - inset;
  const corners = [
    [inset, inset],
    [far, inset],
    [inset, far],
    [far, far],
  ].map(([x = 0, y = 0]) => (y * LOGO_SIZE + x) * 4);
  const own = corners.every((i) => (data[i + 3] ?? 0) > 250);
  const at = corners[0] ?? 0;
  const colour = own ? `rgb(${data[at]} ${data[at + 1]} ${data[at + 2]})` : behind(data);

  return {
    draw(zoom) {
      const { canvas, ctx } = square();
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, LOGO_SIZE, LOGO_SIZE);
      const { x, y, w, h } = place(width, height, own, zoom);
      ctx.drawImage(image, x, y, w, h);
      return canvas.toDataURL("image/png");
    },
  };
}
