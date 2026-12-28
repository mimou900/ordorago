// The picture shown when someone shares a link to the website (WhatsApp, Facebook, LinkedIn): our
// promise next to the real READY screen, one per language that has pictures.
//   pnpm --filter @ordorago/web site:share      (after site:screens; writes public/site/share)
import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LOCALES, hasPictures, isRtl } from "@ordorago/shared/locales";
import { darkTheme } from "@ordorago/shared/tokens";

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const data = (path, type) => `data:${type};base64,${readFileSync(at(path)).toString("base64")}`;
const outfit = (file, range) =>
  `@font-face{font-family:Outfit;font-weight:500 700;src:url(${data(`public/fonts/${file}.woff2`, "font/woff2")});unicode-range:${range}}`;
const { ink, pearl, signalLime } = darkTheme;
mkdirSync(at("public/site/share"), { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const locale of LOCALES.filter(hasPictures)) {
  const { home } = JSON.parse(readFileSync(at(`messages/${locale}.json`), "utf8")).site;
  await page.setContent(`<!doctype html><html lang="${locale}" dir="${isRtl(locale) ? "rtl" : "ltr"}"><style>
    ${outfit("outfit-latin", "U+0000-00FF,U+2000-206F")}
    ${outfit("outfit-latin-ext", "U+0100-02BA,U+1E00-1E9F")}
    body{margin:0;width:1200px;height:630px;overflow:hidden;background:${ink};color:${pearl};font-family:Outfit,sans-serif;font-weight:700;position:relative}
    .mark{position:absolute;inset-block-start:64px;inset-inline-start:72px;font-size:40px;line-height:1;direction:ltr;display:flex;align-items:baseline}
    i{box-sizing:border-box;display:inline-block;width:.72em;height:.72em;margin:0 .035em;border:.115em solid ${pearl};border-radius:50%}
    i.ready{border-color:${signalLime};background:${signalLime}}
    h1{position:absolute;inset-block-end:64px;inset-inline-start:72px;width:690px;margin:0;font-size:84px;line-height:1;letter-spacing:-.03em;white-space:pre-line}
    img{position:absolute;inset-block-start:70px;inset-inline-end:84px;width:330px;border-radius:44px;border:8px solid #07080b;box-shadow:0 0 0 2px #3a3e50}
    </style><div class="mark"><i></i>RD<i></i>RAG<i class="ready"></i></div>
    <h1>${home.title}</h1><img src="${data(`public/site/screens/${locale}/phone-ready.webp`, "image/webp")}">`);
  await page.evaluate("document.fonts.ready.then(() => true)");
  await page.screenshot({ path: at(`public/site/share/${locale}.jpg`), type: "jpeg", quality: 86 });
}
await browser.close();
