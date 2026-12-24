// Photographs the real product screens for the website (public/site/screens/<language>/),
// in every live language: the customer's phone, the staff tablet and the counter screen.
// The pages are the production build; only the orders are samples, served by the small
// stand-in API below. Run it again after a change to those screens:
//   pnpm --filter @ordorago/web build          (with API_URL=http://localhost:4000, the default)
//   pnpm --filter @ordorago/web site:screens   (ports 4000 and 3298 free)
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const WEB = "http://127.0.0.1:3298";
/** One code per language: the web server keeps a branch it has already read. */
const CODES = { en: "demqr234", fr: "demqr235", lt: "demqr236" };
const TOKEN = "s".repeat(22);
const BRANCH = "e2e00000-0000-4000-8000-000000000001";
const PICKUP = {
  en: "Collect it at the counter",
  fr: "À retirer au comptoir",
  lt: "Atsiimkite prie prekystalio",
};
const NAME = "Kebab House";

// ---------------------------------------------------------------- sample orders
const ago = (minutes) => new Date(Date.now() - minutes * 60_000 - 5_000).toISOString();
const waiting = (number, minutes, more = {}) => ({
  id: `order-${number}`,
  number,
  status: "WAITING",
  createdAt: ago(minutes),
  readyPendingUntil: null,
  readyAt: null,
  acknowledgedAt: null,
  collectedAt: null,
  onTheWay: false,
  recalled: false,
  closedAt: null,
  ...more,
});
const ready = (number, minutes, onTheWay = false) =>
  waiting(number, minutes + 7, {
    status: "READY",
    readyAt: ago(minutes),
    acknowledgedAt: onTheWay ? ago(0) : null,
    onTheWay,
  });
const hold = () => ({ readyPendingUntil: new Date(Date.now() + 3_000).toISOString() });
const QUEUES = {
  queue: () => [waiting("034", 6), waiting("035", 4), waiting("036", 2), ready("031", 1)],
  undo: () => [waiting("034", 6, hold()), waiting("035", 4), waiting("036", 2), ready("031", 1)],
  coming: () => [waiting("035", 5), waiting("036", 3), ready("031", 2), ready("034", 0, true)],
};
/** On a narrow screen the Ready tab is one column: the order on its way comes first. */
const NARROW_COMING = () => [waiting("035", 5), waiting("036", 3), ready("034", 0, true)];
let locale = "en";
let narrow = false;
let scene = "queue";
let customer = { status: "WAITING", acknowledged: false };

const view = () => ({
  number: "034",
  recalled: false,
  queuePosition: customer.status === "WAITING" ? 2 : null,
  cancelReason: null,
  ...customer,
});
const branch = () => ({
  id: BRANCH,
  code: CODES[locale],
  name: NAME,
  logoUrl: null,
  pickupText: PICKUP[locale],
  defaultLocale: locale,
  languages: ["en", "lt", "fr"],
  numberFormat: { kind: "range", min: 1, max: 999 },
  settings: { numberFormat: { kind: "range", min: 1, max: 999 }, languages: ["en", "lt", "fr"] },
});

const api = createServer((req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
  const json = (status, body) => {
    res.writeHead(status, { ...cors, "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const stream = (event, data) => {
    res.writeHead(200, { ...cors, "content-type": "text/event-stream" });
    res.write(`retry: 3000\n\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  if (req.method === "OPTIONS") return json(200, {});
  if (path === `/v1/public/branches/${CODES[locale]}`) return json(200, branch());
  if (path.endsWith("/connect")) return json(201, { token: TOKEN, order: view() });
  if (path === `/v1/public/orders/${TOKEN}`) return json(200, view());
  if (path === `/v1/public/orders/${TOKEN}/stream`) return stream("order", view());
  if (path === "/v1/device")
    return json(200, {
      device: { id: "d1", name: "Tablet", mode: scene === "counter" ? "counter" : "queue" },
      counterCode: CODES[locale],
      branch: branch(),
    });
  if (path === `/v1/branches/${BRANCH}/stream`)
    return stream("queue", {
      orders: narrow && scene === "coming" ? NARROW_COMING() : QUEUES[scene](),
    });
  if (path === "/v1/device/counter")
    return stream("numbers", {
      numbers: ["029", "031", "034"],
      preparing: ["035", "036", "037", "038", "039"],
    });
  if (path.endsWith("/orders/closed")) return json(200, []);
  return json(404, { code: "not_found" });
});
await new Promise((done) => api.listen(4000, done));

const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const web = spawn(process.execPath, [next, "start", "--port", "3298", "--hostname", "127.0.0.1"], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, API_URL: "http://localhost:4000" },
});
for (let i = 0; i < 60; i += 1) {
  if (
    await fetch(`${WEB}/sign-in`).then(
      (r) => r.ok,
      () => false,
    )
  )
    break;
  await new Promise((r) => setTimeout(r, 500));
}

// ---------------------------------------------------------------- the photographs
const browser = await chromium.launch();
/** PNG from the browser, WebP on disk (converted by the browser: no image library needed). */
async function save(page, name, clip) {
  await page.evaluate(() => globalThis.document.fonts.ready);
  const png = (await page.screenshot({ animations: "disabled", clip })).toString("base64");
  const webp = await converter.evaluate(async (data) => {
    const image = new globalThis.Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = globalThis.document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext("2d").drawImage(image, 0, 0);
    return canvas.toDataURL("image/webp", 0.86).split(",")[1];
  }, png);
  const folder = join(root, "public/site/screens", locale);
  mkdirSync(folder, { recursive: true });
  const bytes = Buffer.from(webp, "base64");
  writeFileSync(join(folder, `${name}.webp`), bytes);
  console.log(locale, name, `${Math.round(bytes.length / 1024)} KB`);
}
const converter = await browser.newPage();

async function open(viewport, deviceScaleFactor) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor,
    locale,
    reducedMotion: "reduce",
  });
  await context.addCookies([{ name: "NEXT_LOCALE", value: locale, url: WEB }]);
  await context.addInitScript(() => localStorage.setItem("ordorago:device-key", "a".repeat(43)));
  return context.newPage();
}

try {
  for (locale of ["en", "fr", "lt"]) {
    // A phone shown shorter than a real one, so its words stay large on the page
    const phone = await open({ width: 430, height: 690 }, 2);
    customer = { status: "WAITING", acknowledged: false };
    await phone.goto(`${WEB}/r/${CODES[locale]}`);
    await phone.locator("input").first().fill("034");
    await phone.locator("button[type=submit]").click();
    await phone.getByText("034").first().waitFor({ timeout: 8_000 });
    await phone.waitForTimeout(600);
    await save(phone, "phone-preparing");
    for (const [name, acknowledged] of [
      ["phone-ready", false],
      ["phone-coming", true],
    ]) {
      customer = { status: "READY", acknowledged };
      await phone.reload();
      await phone.locator(".screen.ready, .screen").first().waitFor();
      await phone.waitForTimeout(900);
      await save(phone, name);
    }
    await phone.context().close();

    // The staff tablet, and the same page on a narrow screen for phones
    for (const [suffix, viewport] of [
      ["", { width: 1180, height: 740 }],
      ["-narrow", { width: 480, height: 900 }],
    ]) {
      narrow = suffix !== "";
      for (scene of ["queue", "undo", "coming"]) {
        const tablet = await open(viewport, suffix ? 2 : 1.5);
        await tablet.goto(`${WEB}/staff`);
        await tablet.getByText("035").first().waitFor();
        await tablet.waitForTimeout(400);
        // On a phone the orders on their way live in the Ready tab
        if (suffix && scene === "coming") await tablet.locator("nav button").nth(1).click();
        await tablet.waitForTimeout(200);
        await save(
          tablet,
          `staff-${scene}${suffix}`,
          suffix ? { x: 0, y: 0, width: 480, height: 470 } : undefined,
        );
        await tablet.context().close();
      }
    }
    scene = "counter";
    for (const [name, viewport] of [
      ["counter", { width: 960, height: 602 }],
      ["counter-narrow", { width: 640, height: 627 }],
    ]) {
      const tv = await open(viewport, 1.5);
      await tv.goto(`${WEB}/staff/counter`);
      await tv.getByText("034").first().waitFor();
      // The screen asks for one tap before it may play sound; photograph it after that
      const veil = tv.locator("button.fixed");
      await veil.click();
      await veil.waitFor({ state: "detached" });
      await tv.waitForTimeout(500);
      await save(tv, name);
      await tv.context().close();
    }
  }
} finally {
  await browser.close();
  web.kill();
  api.closeAllConnections();
  api.close();
}
