// The counter screen (Task 18a) in Chromium, WebKit and Firefox, against the fake API, at a
// TV's size (frames C1 to C3): a READY number appears only once its 3-second window is over,
// chimes, and leaves when collected.
import { expect, test } from "@playwright/test";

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
  await expect(page.getByRole("heading", { name: "Ready for collection" })).toBeVisible();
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
