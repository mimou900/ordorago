// A restaurant's logo (decision 73). The owner's page draws whatever picture they pick on a
// square and sends it as a PNG, so no SVG or script ever reaches us. The server reads the bytes
// itself (a name or a content type proves nothing) and keeps only what a plain picture needs:
// phones add words, places and other parts to a PNG, and those are left behind.

/** Side of the square we keep, in pixels: sharp on a phone, small on a slow network. */
export const LOGO_SIZE = 256;
export const LOGO_MAX_BYTES = 300 * 1024;

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const KEPT = new Set(["IHDR", "PLTE", "tRNS", "IDAT", "IEND", "sRGB", "gAMA", "cHRM"]);

/** The picture alone, or null when this is not one whole square PNG of our size. */
export function plainLogo(bytes: Uint8Array): Uint8Array<ArrayBuffer> | null {
  if (bytes.length > LOGO_MAX_BYTES || bytes.length < 57) return null;
  if (!SIGNATURE.every((b, i) => bytes[i] === b)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const kept = new Uint8Array(bytes.length);
  kept.set(SIGNATURE);
  let to = SIGNATURE.length;
  let picture = false;
  for (let at = to, n = 0; at + 12 <= bytes.length; n += 1) {
    const length = view.getUint32(at);
    const end = at + 12 + length;
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (end > bytes.length || (n === 0) !== (type === "IHDR")) return null;
    if (n === 0) {
      if (length !== 13) return null;
      if (view.getUint32(at + 8) !== LOGO_SIZE || view.getUint32(at + 12) !== LOGO_SIZE) {
        return null;
      }
    }
    if (KEPT.has(type)) {
      kept.set(bytes.subarray(at, end), to);
      to += end - at;
    }
    if (type === "IDAT") picture = true;
    // Whatever follows the end is not the picture
    if (type === "IEND") return picture && length === 0 ? kept.slice(0, to) : null;
    at = end;
  }
  return null;
}
