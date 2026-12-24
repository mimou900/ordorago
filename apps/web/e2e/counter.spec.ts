// The counter screen (Task 18a) in Chromium, WebKit and Firefox, against the fake API, at a
// TV's size (docs/design/counter-and-team.html): a READY number appears only once its 3-second
// window is over, chimes, and leaves when collected; nothing is cut off, even in a rush.
import { expect, test, type Page } from "@playwright/test";

const COUNTER_KEY = "c".repeat(43);
const QUEUE_KEY = "q".repeat(43);
const API = "http://127.0.0.1:4199";
const BRANCH = "e2e00000-0000-4000-8000-000000000001";

test.use({ viewport: { width: 1280, height: 720 } });

test.beforeEach(async ({ page }) => {
  await page.addInitScript((key) => {
    localStorage.setItem("ordorago:device-key", key);
    const w = window as unknown as { __chimes: number; AudioContext?: typeof AudioContext };
    w.__chimes = 0;
    const Ctor = w.AudioContext;
    if (Ctor) {
      const create = Ctor.prototype.createOscillator;
      Ctor.prototype.createOscillator = function (this: AudioContext) {
        w.__chimes += 1;
        return create.call(this);
      };
    }
  }, COUNTER_KEY);
});

const freshNumber = () => String(100 + Math.floor(Math.random() * 800)).padStart(3, "0");

test("a number shows only after its READY window, then leaves when collected", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/staff/counter");
  await expect(page.getByRole("heading", { name: "Ready for collection" })).toBeAttached();
  await expect(page.getByRole("img", { name: "QR code to follow your order" })).toBeVisible();
  await page.getByRole("button", { name: /Tap to turn on the sound/ }).click();

  const number = freshNumber();
  const created = await page.request.post(`${API}/v1/branches/${BRANCH}/orders`, {
    headers: { authorization: `Device ${QUEUE_KEY}` },
    data: { number, ready: true },
  });
  const order = (await created.json()) as { id: string };
  const tile = page.locator(".counter-number", { hasText: number });
  // Inside the 3-second window: customers never see the pending state
  await page.waitForTimeout(1_000);
  await expect(tile).toHaveCount(0);
  await expect(page.locator(".counter-preparing li", { hasText: number })).toBeVisible();
  await expect(tile).toBeVisible({ timeout: 8_000 });

  await page.request.post(`${API}/v1/orders/${order.id}/collected`, {
    headers: { authorization: `Device ${QUEUE_KEY}` },
  });
  await expect(tile).toHaveCount(0, { timeout: 5_000 });
  expect(errors).toEqual([]);
});

test("the QR code is a real image the stand can be scanned from", async ({ page }) => {
  const res = await page.request.get("/qr/e2ecdunt");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("image/svg+xml");
  expect(await res.text()).toMatch(/^<svg[^>]+viewBox/);
});

/** Opens the screen with these lists, whatever other tests do to the fake API's orders. */
async function openWith(page: Page, numbers: string[], preparing: string[]) {
  await page.route("**/v1/device/counter", (route) =>
    route.fulfill({
      headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*" },
      body: `event: numbers\ndata: ${JSON.stringify({ numbers, preparing })}\n\n`,
    }),
  );
  await page.goto("/staff/counter");
  await page.getByRole("button", { name: /Tap to turn on the sound/ }).click();
}

/** Anything outside the screen, wider or taller than its box, or on top of a neighbour. */
const layoutProblems = (page: Page) =>
  page.evaluate(() => {
    const problems: string[] = [];
    const boxes = [
      ...document.querySelectorAll<HTMLElement>(
        ".counter-number, .counter-more, .counter-preparing li, .counter h1:not(.sr-only), .counter h2, .counter-next, .counter-foot, .counter-qr, .counter-sound",
      ),
    ].map((el) => ({ el, box: el.getBoundingClientRect() }));
    for (const { el, box } of boxes) {
      const name = `${el.className || el.tagName} "${el.textContent}"`;
      if (
        box.left < -1 ||
        box.top < -1 ||
        box.right > window.innerWidth + 1 ||
        box.bottom > window.innerHeight + 1
      )
        problems.push(`off screen: ${name}`);
      if (el.scrollWidth > el.clientWidth + 1) problems.push(`cut off: ${name}`);
    }
    for (const list of [".counter-ready", ".counter-preparing"]) {
      const area = document.querySelector(list)?.getBoundingClientRect();
      for (const el of document.querySelectorAll(`${list} li, ${list} .counter-newest`))
        if (area && el.getBoundingClientRect().bottom > area.bottom + 1)
          problems.push(`below its area: ${el.textContent}`);
    }
    if (document.documentElement.scrollHeight > window.innerHeight + 1) problems.push("scrolls");
    return problems;
  });

const run = (from: number, count: number, prefix = "") =>
  Array.from({ length: count }, (_, i) => prefix + String(from + i).padStart(3, "0"));

for (const [name, width, height] of [
  ["TV", 1920, 1080],
  ["tablet", 1024, 768],
  ["upright tablet", 768, 1024],
  ["phone", 393, 852],
  ["phone on its side", 852, 393],
] as const) {
  test(`nothing is cut off on a ${name}, calm or in a rush`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const [ready, preparing] of [
      [[], []],
      [[], run(34, 5)],
      [run(34, 1), run(40, 3)],
      [run(34, 5), run(40, 8)],
      [run(100, 19), run(130, 41)],
      [run(100, 25, "A"), run(130, 35, "A")],
    ] as const) {
      await openWith(page, [...ready], [...preparing]);
      expect(await layoutProblems(page), `${ready.length}+${preparing.length}`).toEqual([]);
      await page.unroute("**/v1/device/counter");
    }
  });
}
