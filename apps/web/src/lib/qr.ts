// QR codes as SVG, on the server only (qrcode-generator, Task 18a): Ink modules and a
// 4-module quiet zone, on Pearl for screens or white for paper (a printed stand, Task 18b).
import qrcode from "qrcode-generator";

/** The dots of a code, for whoever draws it: the quiet zone counts in `count`. */
export function qrDots(url: string): { count: number; path: string } {
  // Medium error correction: still reads with a smudge or glare on a screen
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  const inside = qr.getModuleCount();
  const quiet = 4;
  let path = "";
  for (let row = 0; row < inside; row += 1) {
    for (let col = 0; col < inside; col += 1) {
      if (qr.isDark(row, col)) path += `M${col + quiet} ${row + quiet}h1v1h-1z`;
    }
  }
  return { count: inside + quiet * 2, path };
}

export function qrSvg(url: string, background: "screen" | "paper" = "screen"): string {
  const fill = background === "paper" ? "#FFFFFF" : "#F6F4EE";
  const { count, path } = qrDots(url);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${count} ${count}" shape-rendering="crispEdges"><rect width="${count}" height="${count}" fill="${fill}"/><path fill="#14161F" d="${path}"/></svg>`;
}
