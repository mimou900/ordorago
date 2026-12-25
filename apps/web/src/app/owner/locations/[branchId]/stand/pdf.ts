// A one-page PDF written by hand, so no library is needed: the drawing as a picture, and the QR
// code on it as shapes in pure black, which every scanner and every printing press likes best.
// For a print shop the page carries 3 mm past the cut and says where the cut is (TrimBox).
import { BLEED, type Box, type QrDots } from "./poster";

const PT = 72 / 25.4;
const n = (mm: number) => (mm * PT).toFixed(3);

export interface PdfPage {
  jpeg: Uint8Array;
  /** Dots of the picture. */
  pixels: { w: number; h: number };
  /** Trimmed paper, in millimetres. */
  trim: { w: number; h: number };
  bleed: boolean;
  qr: QrDots & Box;
  title: string;
}

/** PDF text in UTF-16, for names in any script. */
const text16 = (s: string) =>
  `<FEFF${[...Array(s.length).keys()].map((i) => s.charCodeAt(i).toString(16).padStart(4, "0")).join("")}>`;

export function posterPdf({
  jpeg,
  pixels,
  trim,
  bleed,
  qr,
  title,
}: PdfPage): Uint8Array<ArrayBuffer> {
  const edge = bleed ? BLEED : 0;
  const w = trim.w + edge * 2;
  const h = trim.h + edge * 2;
  const dot = qr.side / qr.count;
  // PDF counts from the bottom; the drawing from the top
  const dots = [...qr.path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)]
    .map(
      ([, x, y]) =>
        `${n(edge + qr.x + Number(x) * dot)} ${n(h - edge - qr.y - (Number(y) + 1) * dot)} ${n(dot)} ${n(dot)} re`,
    )
    .join("\n");
  const content = `q ${n(w)} 0 0 ${n(h)} 0 0 cm /Im0 Do Q\n0 0 0 1 k\n${dots}\nf\n`;
  const page = [0, 0, w, h].map(n).join(" ");
  const cut = [edge, edge, w - edge, h - edge].map(n).join(" ");

  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const put = (part: string | Uint8Array) => {
    const bytes = typeof part === "string" ? encoder.encode(part) : part;
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (...body: (string | Uint8Array)[]) => {
    offsets.push(length);
    put(`${offsets.length} 0 obj\n`);
    body.forEach(put);
    put("\nendobj\n");
  };

  put("%PDF-1.4\n");
  put(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  object("<< /Type /Catalog /Pages 2 0 R >>");
  object("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  object(
    `<< /Type /Page /Parent 2 0 R /MediaBox [${page}] /BleedBox [${page}] /TrimBox [${cut}] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>`,
  );
  object(`<< /Length ${content.length} >>\nstream\n`, content, "\nendstream");
  object(
    `<< /Type /XObject /Subtype /Image /Width ${pixels.w} /Height ${pixels.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
    jpeg,
    "\nendstream",
  );
  object(`<< /Title ${text16(title)} /Creator (ORDORAGO) >>`);
  const start = length;
  put(
    `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${start}\n%%EOF\n`,
  );
  const file = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    file.set(part, at);
    at += part.length;
  }
  return file;
}
