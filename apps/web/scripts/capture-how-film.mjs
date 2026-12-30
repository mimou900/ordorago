// Photographs one order from start to end, then what can go wrong, on the real product screens, for
// the "how it works" film (film/how.html): the staff tablet, the customer's phone and the printed
// code. Where each button sits goes to film/assets/how-taps.js, so the film's finger lands on it.
// The pages are the production build; the orders are samples from the stand-in API below.
//   pnpm --filter @ordorago/web build && node scripts/capture-how-film.mjs   (ports 4000, 4199 and 3298 free)
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const WEB = "http://127.0.0.1:3298";
/** The printed code shows the real address: this browser alone finds it on this computer. */
const APP = "http://app.ordorago.com";
/** One code per language: the web server keeps a branch it has already read. */
const CODES = { en: "demqr234", fr: "demqr235", lt: "demqr236" };
const TOKEN = "s".repeat(22);
/** The phone that scanned first (decision 93), before the counter accepts it. */
const ARRIVAL = "a".repeat(22);
const BRANCH = "e2e00000-0000-4000-8000-000000000001";
const PICKUP = {
  en: "Collect it at the counter",
  fr: "À retirer au comptoir",
  lt: "Atsiimkite prie prekystalio",
};
const COMING = { en: "I'm coming", fr: "J'arrive", lt: "Jau einu" };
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
  waiting(number, minutes + 5, {
    status: "READY",
    readyAt: ago(minutes),
    acknowledgedAt: onTheWay ? ago(0) : null,
    onTheWay,
  });
const others = () => [waiting("032", 4), waiting("033", 2)];
const QUEUES = {
  before: () => others(),
  done: () => others(),
  added: () => [...others(), waiting("034", 0)],
  undo: () => [
    ...others(),
    waiting("034", 3, { readyPendingUntil: new Date(Date.now() + 3_000).toISOString() }),
  ],
  ready: () => [...others(), ready("034", 0)],
  coming: () => [...others(), ready("034", 0, true)],
  // What can go wrong
  early: () => [...others(), ready("034", 2)],
  recalled: () => [...others(), waiting("034", 7, { recalled: true })],
  never: () => [...others(), ready("034", 14)],
  alone: () => [...others(), { ...ready("034", 0), scan: "skipped" }],
};
const AT_COUNTER = {
  receipts: false,
  waiting: [{ id: "phone-034", number: "034", createdAt: ago(0) }],
};
let locale = "en";
let scene = "before";
let queueStream;
const phones = () => (scene === "before" ? AT_COUNTER : { ...AT_COUNTER, waiting: [] });
/** The phone still shows its number at the counter. */
let atCounter = true;
let customer = { status: "WAITING", acknowledged: false };
const view = () => ({
  number: "034",
  recalled: false,
  queuePosition: customer.status === "WAITING" ? 2 : null,
  cancelReason: null,
  ...customer,
});
const LOOK = { foodKind: "kebab", also: [], dish: null, tint: null };
const branch = () => ({
  id: BRANCH,
  code: CODES[locale],
  scan: true,
  name: "Kebab House",
  logoUrl: null,
  pickupText: PICKUP[locale],
  defaultLocale: locale,
  languages: ["en", "lt", "fr"],
  numberFormat: { kind: "range", min: 1, max: 999 },
  restaurant: { name: "Kebab House", look: LOOK },
  settings: {
    counter: "first",
    orderQr: "auto",
    numberFormat: { kind: "range", min: 1, max: 999 },
    languages: ["en", "lt", "fr"],
  },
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
  const show = { state: "show", number: "034" };
  if (path.endsWith("/scan")) return json(200, { arrival: ARRIVAL, ...show });
  if (path === `/v1/public/arrivals/${ARRIVAL}`)
    return json(200, atCounter ? show : { state: "following", token: TOKEN, order: view() });
  if (path === `/v1/public/orders/${TOKEN}`) return json(200, view());
  if (path === `/v1/public/orders/${TOKEN}/stream`) return stream("order", view());
  if (path === "/v1/device")
    return json(200, {
      device: { id: "d1", name: "Tablet", mode: "queue" },
      counterCode: CODES[locale],
      restaurant: {
        name: "Kebab House",
        look: LOOK,
      },
      branch: branch(),
    });
  if (path === `/v1/branches/${BRANCH}/stream`) {
    queueStream = res;
    stream("queue", { orders: QUEUES[scene]() });
    return res.write(`event: arrivals\ndata: ${JSON.stringify(phones())}\n\n`);
  }
  if (path.endsWith("/orders/closed")) return json(200, []);
  if (path.endsWith("/recall") || path.endsWith("/not-collected")) {
    const [order] = QUEUES[scene]().filter((o) => o.number === "034");
    const now = new Date().toISOString();
    return json(
      200,
      path.endsWith("/recall")
        ? { ...order, status: "WAITING", readyAt: null, recalled: true }
        : { ...order, status: "EXPIRED", closedAt: now },
    );
  }
  // The owner's own page (the printed code): the browser tests' sample owner answers
  fetch(`http://127.0.0.1:4199${req.url}`, { headers: { cookie: req.headers.cookie ?? "" } })
    .then(async (r) => {
      res.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "text/plain" });
      // The same restaurant as in the rest of the film
      res.end(
        (await r.text())
          .replaceAll("Pilies gatvė, Vilnius senamiestis", "Kebab House")
          .replaceAll("Kepykla Nr. 1 – Senamiesčio duonos namai", "Kebab House")
          .replaceAll('"defaultLocale":"en"', `"defaultLocale":"${locale}"`)
          .replaceAll('"languages":["en","lt"]', `"languages":["${locale}"]`)
          .replaceAll('"foodKind":"cafe"', '"foodKind":"kebab"')
          .replaceAll('"counter":"one"', '"counter":"first"'),
      );
    })
    .catch(() => json(502, { code: "sample_owner_missing" }));
});
await new Promise((done) => api.listen(4000, "127.0.0.1", done));
const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const start = (port, url) =>
  spawn(process.execPath, [next, "start", "--port", port, "--hostname", "127.0.0.1"], {
    cwd: root,
    stdio: "ignore",
    env: { ...process.env, API_URL: url },
  });
const servers = [
  spawn(process.execPath, ["e2e/fake-api.ts"], { cwd: root, stdio: "ignore" }),
  start("3298", "http://localhost:4000"),
];
const browser = await chromium.launch({
  args: ["--host-resolver-rules=MAP app.ordorago.com:80 127.0.0.1:3298"],
});
async function open(viewport) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    locale,
    colorScheme: "dark",
    reducedMotion: "reduce",
  });
  await context.addCookies([
    { name: "NEXT_LOCALE", value: locale, url: WEB },
    { name: "e2e-owner", value: "approved", url: APP },
    { name: "e2e-shop", value: "first", url: APP },
    { name: "NEXT_LOCALE", value: locale, url: APP },
  ]);
  await context.addInitScript(() => {
    localStorage.setItem("ordorago:device-key", "a".repeat(43));
    localStorage.setItem("ordorago:staff-practice", "1");
  });
  return context.newPage();
}
async function save(target, name) {
  const folder = join(root, "film/assets", locale);
  mkdirSync(folder, { recursive: true });
  await target.screenshot({
    path: join(folder, `how-${name}.jpg`),
    type: "jpeg",
    quality: 90,
    animations: "disabled",
  });
  console.log(locale, name);
}
const taps = {};
/** Where the middle of a button is on its screen, in percent. */
async function aim(name, target) {
  const box = await target.boundingBox();
  const { width, height } = target.page().viewportSize();
  const at = (x, of) => Math.round((x / of) * 1000) / 10;
  (taps[locale] ??= {})[name] = [
    at(box.x + box.width / 2, width),
    at(box.y + box.height / 2, height),
  ];
}
try {
  for (let i = 0; i < 80; i += 1) {
    if (
      await fetch(`${WEB}/sign-in`).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    await new Promise((r) => setTimeout(r, 500));
  }
  for (locale of ["en", "fr", "lt"]) {
    const phone = await open({ width: 400, height: 760 });
    for (const [name, status, acknowledged, more] of [
      ["phone-show", "WAITING", false],
      ["phone-preparing", "WAITING", false],
      ["phone-ready", "READY", false],
      ["phone-coming", "READY", true],
      ["phone-collected", "COLLECTED", true],
      ["phone-sorry", "WAITING", false, { recalled: true }],
      ["phone-cancelled", "CANCELLED", false, { cancelReason: "out_of_stock" }],
    ]) {
      customer = { status, acknowledged, ...more };
      atCounter = name === "phone-show";
      if (atCounter) await phone.goto(`${WEB}/r/${CODES[locale]}`);
      else await phone.reload();
      await phone.waitForTimeout(1_500);
      await save(phone, name);
      if (name === "phone-ready")
        await aim("phone-coming", phone.getByRole("button", { name: COMING[locale] }));
    }
    await phone.context().close();
    // One tablet all along, as in a restaurant: it remembers the last number it gave
    scene = "before";
    const tablet = await open({ width: 860, height: 600 });
    await tablet.goto(`${WEB}/staff`);
    await tablet.getByText("033").first().waitFor();
    const show = async (name) => {
      scene = name;
      const queue = JSON.stringify({ orders: QUEUES[name]() });
      queueStream.write(
        `event: queue\ndata: ${queue}\n\nevent: arrivals\ndata: ${JSON.stringify(phones())}\n\n`,
      );
      await tablet.waitForTimeout(500);
    };
    const order = tablet.locator('[data-order-id="order-034"]');
    const phoneTile = tablet.locator('[data-order-id="phone-034"]');
    const problem = tablet.locator(".staff-problem");
    const choices = tablet.locator(".staff-problems button");
    const pick = tablet.locator(".staff-pick button").first();
    for (const name of ["before", "added", "undo", "ready", "coming", "done"]) {
      await show(name);
      await save(tablet, `staff-${name}`);
      if (name === "before") {
        await aim("new", phoneTile);
        await aim("problem", problem);
      } else if (name !== "done") await aim(name, order);
    }
    // Too early, then never collected: "Problem?", what happened, which number
    for (const [name, choice, after] of [
      ["early", 0, "recalled"],
      ["never", 1, "done"],
    ]) {
      // A fresh screen: nothing is said about an earlier case
      scene = name;
      await tablet.reload();
      await order.waitFor();
      await tablet.waitForTimeout(500);
      await save(tablet, `staff-${name}`);
      await problem.click();
      await choices.first().waitFor();
      await save(tablet, `staff-${name}-what`);
      await aim(`${name}-what`, choices.nth(choice));
      if (name === "never") await aim("cancel", choices.nth(2));
      await choices.nth(choice).click();
      await pick.waitFor();
      await save(tablet, `staff-${name}-which`);
      await aim(`${name}-which`, pick);
      await pick.click();
      await show(after);
      await save(tablet, `staff-${name}-after`);
    }
    scene = "alone";
    await tablet.reload();
    await order.waitFor();
    await tablet.waitForTimeout(500);
    await save(tablet, "staff-alone");
    await show("added");
    await tablet.context().setOffline(true);
    await tablet.waitForTimeout(1_000);
    await save(tablet, "staff-offline");
    await order.click();
    await tablet.waitForTimeout(500);
    await save(tablet, "staff-saved");
    await tablet.context().close();
    const paper = await open({ width: 1180, height: 1000 });
    await paper.goto(`${APP}/owner/locations/b0000000-0000-4000-8000-0000000000e2/stand`);
    await paper.waitForTimeout(2_000);
    await save(paper.locator("canvas.poster"), "code");
    await paper.context().close();
  }
  writeFileSync(
    join(root, "film/assets/how-taps.js"),
    `// Written by scripts/capture-how-film.mjs\nglobalThis.TAPS = ${JSON.stringify(taps, null, 2)};\n`,
  );
} finally {
  await browser.close();
  for (const s of servers) s.kill();
  api.closeAllConnections();
  api.close();
}
