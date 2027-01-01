// The customer page in Chromium, WebKit and Firefox, against the fake API (decision 35).
// Sound and vibration can't be heard here, so the page's calls are counted instead: every
// oscillator the alarm starts, and every navigator.vibrate call.
import { expect, test, type Page } from "@playwright/test";

const API = "http://127.0.0.1:4199";
const PAGE = "/r/e2etest1";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as {
      __beeps: number;
      __vibrations: number;
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    w.__beeps = 0;
    w.__vibrations = 0;
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    if (Ctor) {
      const create = Ctor.prototype.createOscillator;
      Ctor.prototype.createOscillator = function (this: AudioContext) {
        w.__beeps += 1;
        return create.call(this);
      };
    }
    Object.defineProperty(navigator, "vibrate", {
      configurable: true,
      value: () => {
        w.__vibrations += 1;
        return true;
      },
    });
  });
});

const beeps = (page: Page) =>
  page.evaluate(() => (window as unknown as { __beeps: number }).__beeps);
/**
 * Whether this engine can actually play sound here. Playwright's WebKit for Windows has no
 * Web Audio (real Safari does), nor does an iPhone in Lockdown Mode, and a CI machine has
 * no sound card, so Firefox there never starts its audio. Without sound the alarm still
 * rings through the screen and the vibration calls, and the page must not break.
 */
async function audioOrNote(page: Page) {
  const can = await page.evaluate(async () => {
    const C =
      (window as unknown as { AudioContext?: typeof AudioContext }).AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return false;
    const probe = new C();
    await Promise.race([probe.resume(), new Promise((r) => setTimeout(r, 1_000))]);
    const running = probe.state === "running";
    void probe.close();
    return running;
  });
  if (!can) {
    test.info().annotations.push({
      type: "note",
      description:
        "this engine can't play sound here: beeps not checked, rings counted by vibration calls",
    });
  }
  return can;
}

const vibrations = (page: Page) =>
  page.evaluate(() => (window as unknown as { __vibrations: number }).__vibrations);

const ENGLISH = { field: "Order number", button: "Track my order" };
const LITHUANIAN = { field: "Užsakymo numeris", button: "Sekti užsakymą" };

async function connect(page: Page, number: string, words = ENGLISH) {
  await page.goto(PAGE);
  await page.getByLabel(words.field).fill(number);
  await page.getByRole("button", { name: words.button }).click();
  await expect(page.locator(".big")).toContainText(number.padStart(3, "0"));
  const token = await page.evaluate(
    () => JSON.parse(localStorage.getItem("ordorago:order:e2etest1") ?? "{}").token as string,
  );
  expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
  return token;
}

async function staffPressesReady(page: Page, token: string) {
  const res = await page.request.post(`${API}/__test/${token}/ready`);
  expect(res.ok()).toBe(true);
}

test.describe("a phone in Lithuanian", () => {
  test.use({ locale: "lt-LT" });

  test("READY in Lithuanian: the number stays on one line, the button stays on screen", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    const token = await connect(page, "34", LITHUANIAN);
    await staffPressesReady(page, token);
    const number = page.locator(".ready-number");
    await expect(number).toContainText("034");
    const lines = await number.evaluate(
      (el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).fontSize),
    );
    expect(lines).toBeLessThan(1.5);
    await expect(page.getByRole("button", { name: "Jau einu" })).toBeInViewport({ ratio: 1 });
  });
});

test("READY rings like a pager, again and again, until I'm coming", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const token = await connect(page, "21");
  await expect(page.getByText("Being prepared").first()).toBeVisible();

  await staffPressesReady(page, token);
  await expect(page.getByRole("heading", { name: "Your order is ready!" })).toBeVisible();
  await expect(page.locator(".screen.ready")).toBeVisible();

  // It rings every 3 seconds: 3 rings within about 7 s (one vibration each)
  // 15 s to see 3 rings: on a busy machine (all engines at once) the page starts later
  await expect.poll(() => vibrations(page), { timeout: 15_000 }).toBeGreaterThanOrEqual(3);
  // With sound, each ring is a burst of 8 beeps
  if (await audioOrNote(page)) expect(await beeps(page)).toBeGreaterThanOrEqual(16);

  await page.getByRole("button", { name: "I'm coming" }).click();
  await expect(page.getByText("You're on your way!")).toBeVisible();
  const rings = await vibrations(page);
  const after = await beeps(page);
  await page.waitForTimeout(4_000);
  expect(await vibrations(page)).toBe(rings);
  expect(await beeps(page)).toBe(after);
  expect(errors).toEqual([]);
});

test("a stream held back on the way: READY still arrives, by checking the status", async ({
  page,
}) => {
  // 900+ gets a silent stream from the fake API, like the founder's iPhone got
  const token = await connect(page, "901");
  await staffPressesReady(page, token);
  // The page waits 6 s for a first event, then checks every 5 s
  await expect(page.locator(".screen.ready")).toBeVisible({ timeout: 15_000 });
  // The full alarm, not just the screen
  await expect.poll(() => vibrations(page), { timeout: 8_000 }).toBeGreaterThan(0);
  if (await audioOrNote(page)) {
    await expect.poll(() => beeps(page), { timeout: 8_000 }).toBeGreaterThan(0);
  }
});

test("the mute button silences the alarm; the screen and the vibration stay", async ({ page }) => {
  const token = await connect(page, "33");
  await page.getByRole("button", { name: "Sound on. Mute" }).click();
  await staffPressesReady(page, token);
  await expect(page.locator(".screen.ready")).toBeVisible();
  await page.waitForTimeout(4_000);
  expect(await beeps(page)).toBe(0);
  expect(await vibrations(page)).toBeGreaterThanOrEqual(2);
});

test("the page comes back with the same order after a reload", async ({ page }) => {
  await connect(page, "44");
  await page.reload();
  await expect(page.locator(".big")).toContainText("044");
  await expect(page.getByText("Being prepared").first()).toBeVisible();
});

test("web push: the page may register its service worker, and works whether alerts are allowed or not", async ({
  page,
  context,
  browserName,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Allow notifications where the engine lets a test do so (no real push service here)
  await context.grantPermissions(["notifications"]).catch(() => undefined);
  await connect(page, "55");
  await expect(page.getByText("Being prepared").first()).toBeVisible();

  const support = await page.evaluate(() => ({
    push: "serviceWorker" in navigator && "PushManager" in window,
    permission: "Notification" in window ? Notification.permission : "none",
  }));
  if (support.push) {
    // The page's security policy (worker-src 'self') lets it register /sw.js
    const registered = await page.evaluate(async () => {
      const r = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      return r.scope;
    });
    expect(registered).toMatch(/\/$/);
  }
  if (support.push && support.permission === "granted") {
    // Allowed: the page subscribed by itself, and handed the subscription to the API
    // (a real push service is needed for the subscription itself; checked on the phone)
    await expect
      .poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration("/"))))
      .toBe(true);
  } else {
    test.info().annotations.push({
      type: "note",
      description: `${browserName}: notifications ${support.permission} in this test browser; the subscribe flow is covered by unit tests and the phone test`,
    });
  }
  expect(errors).toEqual([]);
});

test("pager mode: offered where push isn't on, turns on and off, never breaks the page", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await connect(page, "66");
  const card = page.locator(".card.alert");
  // Each engine shows the one option it can offer: pager mode, or alerts to turn on
  await expect(card).toHaveAttribute("data-alert", /offerPager|offerPush|alertsOn/);
  if ((await card.getAttribute("data-alert")) === "offerPager") {
    await page.getByRole("button", { name: "Keep my phone as pager" }).click();
    await expect(card).toHaveAttribute("data-alert", "pagerOn");
    await expect(page.getByText("Pager mode is on")).toBeVisible();
    await page.getByRole("button", { name: "Turn off pager mode" }).click();
    await expect(card).toHaveAttribute("data-alert", "offerPager");
  }
  // The reserved slot exists and stays hidden
  await expect(page.locator('[data-slot="waiting-extras"]')).toBeHidden();
  expect(errors).toEqual([]);
});

test("two orders at once: the ready one takes the screen, and its end leads back to the other", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 375, height: 667 });
  const first = await connect(page, "71");
  await page.getByRole("button", { name: "Add another order" }).click();
  await page.getByRole("button", { name: "Yes, new order" }).click();
  await page.getByLabel("Order number").fill("72");
  await page.getByRole("button", { name: "Track my order" }).click();
  await expect(page.locator(".big")).toContainText("072");

  await page.getByRole("button", { name: "Back to your orders" }).click();
  await expect(page.locator(".line")).toHaveCount(2);
  await staffPressesReady(page, first);
  await expect(page.locator(".ready-number")).toContainText("071");
  await page.getByRole("button", { name: "I'm coming" }).click();
  await page.request.post(`${API}/__test/${first}/collected`);
  await expect(page.getByRole("heading", { name: "Enjoy your meal!" })).toBeVisible();
  const wide = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
  expect(await wide()).toBe(false);

  await page.getByRole("button", { name: "Not now" }).click();
  await expect(page.getByRole("heading", { name: "Thank you!" })).toBeVisible();
  expect(await wide()).toBe(false);
  await page.getByRole("button", { name: "Back to your orders" }).last().click();
  await expect(page.locator(".big")).toContainText("072");

  // Opened again: only the order that is still open
  await page.reload();
  await expect(page.locator(".big")).toContainText("072");
  await expect(page.getByRole("button", { name: "Back to your orders" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

// The founder, 2026-12-30: the same on every Android and iPhone, in every language
for (const lang of ["en", "lt", "fr"]) {
  test(`${lang}: the whole screen fits every phone, without scrolling`, async ({ page }) => {
    const fits = async (what: string) => {
      for (const [width, height] of [
        [320, 568],
        [360, 560],
        [375, 553],
        [393, 660],
        [430, 740],
      ] as const) {
        await page.setViewportSize({ width, height });
        // A letter new to the page (ė, š) loads one more font file: measure with it
        await page.evaluate(() => document.fonts.ready);
        const over = await page.evaluate(() => [
          document.documentElement.scrollWidth - window.innerWidth,
          document.documentElement.scrollHeight - window.innerHeight,
        ]);
        expect(over, `${what} at ${width} x ${height}`).toEqual([0, 0]);
      }
    };
    const number = String(100 + Math.floor(Math.random() * 800));
    await page.goto(`${PAGE}?lang=${lang}`);
    await fits("the number to type");
    await page.locator("input[name=number], .number-input").first().fill(number);
    await page.locator(".primary").first().click();
    await expect(page.locator(".big")).toContainText(number);
    await expect(page.locator(".card.alert")).toBeVisible();
    await fits("being prepared");
  });
}
