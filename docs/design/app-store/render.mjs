// Makes the App Store pictures from page.html into out/ (not in git): 1206 × 2622 (the size
// Apple asks for first), the same at 1320 × 2868 (6.9-inch, "-large"), and the two wide ones.
//   node docs/design/app-store/render.mjs [languages, "en,fr"] [pictures, "1,2,3,4,5,6,header,search"]
import { createReadStream, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = join(here, "../../..");
const web = createRequire(join(root, "apps/web/package.json"));
const { chromium } = web("@playwright/test");

// The review counter's code: the one QR in our pictures must be real
const qr = web("qrcode-generator")(0, "M");
qr.addData("https://ordorago.com/r/4vj7zu2y");
qr.make();
const n = qr.getModuleCount();
let path = "";
for (let y = 0; y < n; y++)
  for (let x = 0; x < n; x++) if (qr.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
writeFileSync(
  join(here, "qr.svg"),
  `<svg viewBox="0 0 ${n} ${n}"><path fill="#14161f" stroke="#14161f" stroke-width="0.04" d="${path}"/></svg>`,
);

const types = {
  ".html": "text/html",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ttf": "font/ttf",
};
const server = createServer((req, res) => {
  const file = join(root, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!file.startsWith(root) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
}).listen(0, "127.0.0.1");
await new Promise((done) => server.once("listening", done));

mkdirSync(join(here, "out"), { recursive: true });
const [langs = "en,fr", shots = "1,2,3,4,5,6,header,search"] = process.argv.slice(2);
const browser = await chromium.launch();
await Promise.all(
  langs.split(",").map(async (lang) => {
    const page = await browser.newPage({ viewport: { width: 1320, height: 2868 } });
    for (const shot of shots.split(",")) {
      const address = `http://127.0.0.1:${server.address().port}/docs/design/app-store/page.html`;
      await page.goto(`${address}?lang=${lang}&shot=${shot}`);
      await page.waitForSelector("body[data-ready]", { timeout: 10_000 });
      const picture = (name, width, height) =>
        page.screenshot({
          path: join(here, "out", `${lang}-${name}.png`),
          clip: { x: 0, y: 0, width, height },
          fullPage: true,
        });
      if (shot === "header") await picture(shot, 3840, 1646);
      else if (shot === "search") await picture(shot, 3840, 2560);
      else {
        await picture(`${shot}-large`, 1320, 2868);
        // The two sizes differ in shape by less than a pixel in a thousand
        await page.addStyleTag({
          content:
            ".shot { transform: scale(calc(1206 / 1320), calc(2622 / 2868)); transform-origin: 0 0; }",
        });
        await picture(shot, 1206, 2622);
      }
    }
  }),
);
await browser.close();
server.close();
