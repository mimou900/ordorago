// QR codes as SVG, on the server only (qrcode-generator, Task 18a): Ink modules and a
// 4-module quiet zone, on Pearl for screens or white for paper (a printed stand, Task 18b).
import qrcode from "qrcode-generator";

export function qrSvg(url: string, background: "screen" | "paper" = "screen"): string {
  const fill = background === "paper" ? "#FFFFFF" : "#F6F4EE";
  // Medium error correction: still reads with a smudge or glare on a screen
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  const count = qr.getModuleCount();
  const quiet = 4;
  const size = count + quiet * 2;
  let path = "";
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (qr.isDark(row, col)) path += `M${col + quiet} ${row + quiet}h1v1h-1z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="${fill}"/><path fill="#14161F" d="${path}"/></svg>`;
}
