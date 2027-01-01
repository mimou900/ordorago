// The whole product against the real stack (Task 19, the "pilot-ready" gate): a customer's
// phone, the staff tablet and the counter screen, with the real API, worker, and Postgres
// in between. Nothing is faked: READY commits after the server's 3-second window,
// alerts travel through the outbox and the live streams.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { qrSvg } from "../src/lib/qr";

const API_URL = "http://127.0.0.1:4000";

/** packages/db/src/cli/seed-e2e.ts (test values for the local database only). */
const SEED = {
  queueKey: "e2eQueueTabletKeyForLocalTestsOnly000000000",
  counterKey: "e2eCounterScreenKeyForLocalTestsOnly0000000",
  orderQrKey: "e2eOrderQrScreenKeyForLocalTestsOnly0000000",
  pin: "4821",
  counterCode: "demqr234",
  firstKey: "e2eScanFirstTabletKeyForLocalTestsOnly00000",
  firstCode: "demfr234",
} as const;

let next = 100 + Math.floor(Math.random() * 400);
/** A number no other test has used in this run (the demo branch takes 1 to 999). */
const freshNumber = () => String((next += 7) % 999 || 1);
const padded = (n: string) => n.padStart(3, "0");

async function device(browser: Browser, key: string, viewport: { width: number; height: number }) {
  const context = await browser.newContext({ viewport, isMobile: false, hasTouch: false });
  await context.addInitScript((k) => {
    localStorage.setItem("ordorago:device-key", k);
    localStorage.setItem("ordorago:staff-practice", "1");
  }, key);
  return context.newPage();
}

/** The printed code asks which order; typing its number always works (decision 63). */
async function typeNumber(page: Page, number: string) {
  const field = page.getByLabel("Order number");
  const type = page.getByRole("button", { name: "Type my number" });
  const no = page.getByRole("button", { name: "Not my number" });
  await expect(async () => {
    if (await no.isVisible()) await no.click();
    if (await type.isVisible()) await type.click();
    await expect(field).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 15_000 });
  await field.fill(number);
  await page.getByRole("button", { name: "Track my order" }).click();
}

async function customer(browser: Browser, number: string) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto(`/r/${SEED.counterCode}`);
  await typeNumber(page, number);
  await expect(page.locator(".big").filter({ hasText: padded(number) })).toBeVisible();
  await expect(page.getByText("Being prepared").first()).toBeVisible();
  return page;
}

async function tablet(browser: Browser) {
  const page = await device(browser, SEED.queueKey, { width: 1180, height: 820 });
  await page.goto("/staff");
  await expect(page.getByText("Live")).toBeVisible();
  return page;
}

/** Types a number on the tablet's own keys, after one of its buttons. */
async function typeOn(staff: Page, number: string, opener = "Other number") {
  await staff.getByRole("button", { name: new RegExp(`^${opener}`) }).click();
  const pad = staff.getByRole("dialog", { name: opener });
  for (const d of number) await pad.getByRole("button", { name: d, exact: true }).click();
  return pad;
}

const card = (staff: Page, number: string, state = "") =>
  staff.getByRole("button", { name: new RegExp(`^Order ${padded(number)}${state}`) });

test("connect, READY after the server's window, I'm coming, Collected; the counter follows", async ({
  browser,
}) => {
  const number = freshNumber();
  const phone = await customer(browser, number);
  const staff = await tablet(browser);
  const counter = await device(browser, SEED.counterKey, { width: 1280, height: 720 });
  await counter.goto("/staff/counter");
  await counter.getByRole("button", { name: /Tap to turn on the sound/ }).click();
  const tile = counter.locator(".counter-number", { hasText: padded(number) });

  // The customer's order is on the tablet, in Waiting
  await card(staff, number).click();
  await expect(card(staff, number, ", about to be ready")).toBeVisible();
  // Inside the window nobody but staff knows
  await expect(phone.locator(".screen.ready")).toHaveCount(0);
  await expect(tile).toHaveCount(0);
  // After it: the customer's READY screen, the counter's number, the tablet's Ready column
  await expect(phone.getByRole("heading", { name: "Your order is ready!" })).toBeVisible({
    timeout: 20_000,
  });
  await expect(tile).toBeVisible();
  await expect(card(staff, number, ", ready")).toBeVisible();

  await phone.getByRole("button", { name: "I'm coming" }).click();
  await expect(phone.getByText("You're on your way!")).toBeVisible();
  await expect(card(staff, number, ", ready, customer on the way")).toBeVisible();

  await card(staff, number, ", ready, customer on the way").click();
  await expect(phone.getByRole("heading", { name: "Enjoy your meal!" })).toBeVisible();
  await expect(tile).toHaveCount(0);
  await expect(card(staff, number)).toHaveCount(0);

  // The private stars, saved by the real API
  await phone.getByRole("radio", { name: "4 stars out of 5" }).check();
  // The screen's own line (the live region outside #app announces the same words)
  await expect(phone.locator("#app").getByText("will see your rating.")).toBeVisible();
});

test("Not ready yet takes READY back; the customer is told, then READY comes again", async ({
  browser,
}) => {
  const number = freshNumber();
  const phone = await customer(browser, number);
  const staff = await tablet(browser);
  await card(staff, number).click();
  await expect(phone.getByRole("heading", { name: "Your order is ready!" })).toBeVisible({
    timeout: 20_000,
  });
  await staff.getByRole("button", { name: "Problem?" }).click();
  await staff.getByRole("button", { name: /^The food isn’t ready yet/ }).click();
  await staff
    .getByRole("dialog", { name: "Which number isn’t ready?" })
    .getByRole("button", { name: `Order ${padded(number)}, ready for` })
    .click();
  // Back to Being prepared, and the page says sorry
  await expect(phone.getByRole("heading", { name: "Being prepared" })).toBeVisible();
  await expect(
    phone.getByRole("paragraph").filter({ hasText: "Your order needs a little more time" }),
  ).toBeVisible();
  await expect(card(staff, number, ", taken back")).toBeVisible();
  await card(staff, number).click();
  await expect(phone.getByRole("heading", { name: "Your order is ready!" })).toBeVisible({
    timeout: 20_000,
  });
});

test("the customer never came: staff close the order, and the phone says it is over", async ({
  browser,
}) => {
  const number = freshNumber();
  const phone = await customer(browser, number);
  const staff = await tablet(browser);
  await card(staff, number).click();
  await expect(phone.getByRole("heading", { name: "Your order is ready!" })).toBeVisible({
    timeout: 20_000,
  });
  await staff.getByRole("button", { name: "Problem?" }).click();
  await staff.getByRole("button", { name: /^The customer never came/ }).click();
  await staff
    .getByRole("dialog", { name: "Who never came?" })
    .getByRole("button", { name: `Order ${padded(number)}, ready for` })
    .click();
  await expect(
    phone.getByRole("heading", { name: `Order #${padded(number)} is no longer tracked` }),
  ).toBeVisible();
  await expect(card(staff, number)).toHaveCount(0);
});

test("cancelling on the tablet needs a staff PIN; the customer sees the reason", async ({
  browser,
}) => {
  const number = freshNumber();
  const phone = await customer(browser, number);
  const staff = await tablet(browser);
  await staff.getByRole("button", { name: "Problem?" }).click();
  const found = await typeOn(staff, number, "Cancel an order");
  await found.getByRole("button", { name: "Cancel this order" }).click();
  const pin = staff.getByRole("dialog", { name: "Enter your PIN" });
  // A wrong PIN first
  for (const d of "0000") await pin.getByRole("button", { name: d, exact: true }).click();
  await staff
    .getByRole("dialog", { name: /Cancel order/ })
    .getByRole("button", { name: "Cancel order" })
    .click();
  await expect(
    staff.getByRole("dialog", { name: "Enter your PIN" }).getByRole("alert"),
  ).toContainText("That PIN isn't right");
  for (const d of SEED.pin) {
    await staff
      .getByRole("dialog", { name: "Enter your PIN" })
      .getByRole("button", { name: d, exact: true })
      .click();
  }
  const reasons = staff.getByRole("dialog", { name: `Cancel order ${padded(number)}?` });
  await reasons.getByRole("radio", { name: "The kitchen is closed" }).check();
  await reasons.getByRole("button", { name: "Cancel order" }).click();
  await expect(
    phone.getByRole("heading", { name: `Order #${padded(number)} was cancelled` }),
  ).toBeVisible();
  await expect(phone.getByText("The kitchen has closed")).toBeVisible();
  await expect(card(staff, number)).toHaveCount(0);
});

test("any number: one nobody connected to, READY, then the customer joins it already ready", async ({
  browser,
}) => {
  const number = freshNumber();
  const staff = await tablet(browser);
  await (await typeOn(staff, number)).getByRole("button", { name: "Food is ready" }).click();
  // No phone follows it, so the screen tells staff to call the number
  const noPhone = `${padded(number)} is ready. No phone: call the number.`;
  await expect(staff.getByRole("button", { name: noPhone })).toBeVisible({ timeout: 20_000 });

  // One shared order: the customer who types the number later sees it ready at once
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phone = await context.newPage();
  await phone.goto(`/r/${SEED.counterCode}`);
  await typeNumber(phone, number);
  await expect(phone.getByRole("heading", { name: "Your order is ready!" })).toBeVisible();
});

/** The state the order QR screen gets, read with its own key as the screen does. */
async function orderQrState() {
  const abort = new AbortController();
  const res = await fetch(`${API_URL}/v1/device/order-qr`, {
    headers: { authorization: `Device ${SEED.orderQrKey}` },
    signal: abort.signal,
  });
  if (!res.body) throw new Error("the order QR stream has no body");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const state = /event: state\ndata: (.+)\n\n/;
  let text = "";
  while (!state.test(text)) {
    const { value, done } = await reader.read();
    if (done) throw new Error("the order QR stream ended");
    text += decoder.decode(value, { stream: true });
  }
  abort.abort();
  return JSON.parse(state.exec(text)?.[1] ?? "") as {
    offer: { number: string; ticket: string } | null;
  };
}

test("the order QR screen: staff type the number, one scan opens the order, then READY", async ({
  browser,
}) => {
  const number = freshNumber();
  const staff = await tablet(browser);
  const till = await device(browser, SEED.orderQrKey, { width: 1180, height: 820 });
  await till.goto("/staff/order-qr");
  await expect(till.getByRole("img", { name: /QR code/ })).toHaveCount(0);

  await (await typeOn(staff, number)).getByRole("button", { name: "Show QR code" }).click();
  const strip = staff.getByRole("region", { name: /On the customer’s screen/ });
  await expect(strip.getByText(padded(number))).toBeVisible();
  const code = till.getByRole("img", { name: `QR code for order ${padded(number)}` });
  await expect(code).toBeVisible();
  // Nothing is in the queue until the customer scans
  await expect(card(staff, number)).toHaveCount(0);

  // What the picture on the tablet really says is what the phone opens
  const { offer } = await orderQrState();
  const path = `/r/${SEED.counterCode}?s=${offer?.ticket}`;
  const link = new URL(path, till.url()).toString();
  expect(await code.getAttribute("src")).toBe(
    `data:image/svg+xml,${encodeURIComponent(qrSvg(link))}`,
  );
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phone = await context.newPage();
  await phone.goto(link);
  await expect(phone.locator(".big").filter({ hasText: padded(number) })).toBeVisible();
  await expect(phone.getByText("Being prepared").first()).toBeVisible();
  expect(new URL(phone.url()).search).toBe("");

  // The code is gone from both tablets, and the order is in Waiting
  // The screen speaks the location's main language, Lithuanian here
  await expect(till.getByText(`Užsakymas ${padded(number)} jau jūsų telefone`)).toBeVisible();
  await expect(code).toHaveCount(0);
  await expect(strip).toHaveCount(0);
  await card(staff, number).click();
  await expect(phone.getByRole("heading", { name: "Your order is ready!" })).toBeVisible({
    timeout: 20_000,
  });
});

test("one printed code: staff add the order, the scan opens it, one yes, then READY", async ({
  browser,
}) => {
  const staff = await tablet(browser);
  // One tap adds the next number of the day
  const add = staff.getByRole("button", { name: /^\+ New order \d+$/ });
  const number = /\d+/.exec((await add.textContent()) ?? "")?.[0] ?? "";
  await add.click();
  const strip = staff.getByRole("region", { name: /The customer hasn’t scanned yet/ });
  await expect(strip.getByText(padded(number))).toBeVisible();

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phone = await context.newPage();
  await phone.goto(`/r/${SEED.counterCode}`);
  const opened = phone.getByRole("heading", { name: "Being prepared" });
  const mine = phone.getByRole("button", { name: `Yes, ${padded(number)} is mine. Alert me` });
  // It opens at once. A phone of a test before may still wait at this counter: then it asks
  await expect(opened.or(mine)).toBeVisible();
  // The cashier sees that somebody scanned it
  await expect(strip).toHaveCount(0);
  if (await mine.isVisible()) await mine.click();
  await expect(opened).toBeVisible();

  // A friend follows with the ticket on the first phone, never its private token
  await phone.getByRole("button", { name: "Share with a friend" }).click();
  const src = await phone.getByRole("img", { name: /QR code to follow/ }).getAttribute("src");
  const ticket = new URL(src ?? "", phone.url()).searchParams.get("s");
  const friend = await browser.newPage();
  await friend.goto(`/r/${SEED.counterCode}?s=${ticket}`);
  await expect(friend.locator(".big").filter({ hasText: padded(number) })).toBeVisible();

  await card(staff, number).click();
  for (const page of [phone, friend]) {
    await expect(page.getByRole("heading", { name: "Your order is ready!" })).toBeVisible({
      timeout: 20_000,
    });
  }
});

test("scan first: the phone shows a number, the counter accepts it, undoes it, then READY", async ({
  browser,
}) => {
  const phone = await (
    await browser.newContext({ viewport: { width: 390, height: 844 } })
  ).newPage();
  await phone.goto(`/r/${SEED.firstCode}`);
  const heading = phone.getByRole("heading", { name: /Show this number at the counter/ });
  await expect(heading).toBeVisible();
  const number = /^\d+/.exec((await heading.textContent()) ?? "")?.[0] ?? "";
  await phone.locator("body").click({ position: { x: 60, y: 600 } });
  await expect(phone.getByText("Your phone will ring")).toBeVisible();

  const staff = await device(browser, SEED.firstKey, { width: 1180, height: 820 });
  await staff.goto("/staff");
  const waiting = staff.getByRole("button", { name: `Number ${number} at the counter. Accept` });
  await waiting.click();
  await expect(phone.getByText("Being prepared").first()).toBeVisible();
  await staff.getByRole("button", { name: "Undo" }).click();
  await expect(heading).toBeVisible();
  await waiting.click();
  await card(staff, number).click();
  await expect(phone.getByRole("heading", { name: "Your order is ready!" })).toBeVisible({
    timeout: 20_000,
  });

  // Over and rated: a refresh stays there, and a new number needs a yes (decision 95)
  await staff.getByRole("button", { name: `Order ${number}, ready. Mark collected` }).click();
  await phone.locator(".stars label").nth(4).click();
  const thanks = phone.getByRole("heading", { name: "Thank you!" });
  await expect(thanks).toBeVisible();
  await phone.goto(`/r/${SEED.firstCode}`);
  await expect(thanks).toBeVisible();
  await phone.getByRole("button", { name: "Order again" }).click();
  await phone.getByRole("button", { name: "Yes, new order" }).click();
  await expect(heading).toBeVisible();
  expect(await heading.textContent()).not.toMatch(new RegExp(`^${number}\\b`));

  await staff.getByRole("button", { name: "+ Customer without a phone" }).click();
  await expect(staff.locator("#main").getByText("Tell the customer this number")).toBeVisible();
});
