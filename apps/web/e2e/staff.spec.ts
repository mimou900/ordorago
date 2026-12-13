// The staff tablet (Task 17) in Chromium, WebKit and Firefox, against the fake API, at a
// landscape tablet's size (frame S1).
//   The timing run: a person needs about 1.5 s to type "34" and press READY, so the screen
//   has 1.5 s to show the server's window on the card for the whole thing to fit in 3 s. Asserted in
//   Chromium (the engine of the tablets we recommend); WebKit and Firefox record their time,
//   since three engines sharing one test machine slow each other down.
//   The run with a person who has never seen it is done by hand (docs/blueprint.md §15).
import { expect, test, type Page } from "@playwright/test";

const KEY = "e".repeat(43);

test.use({ viewport: { width: 1180, height: 820 } });

test.beforeEach(async ({ page }) => {
  await page.addInitScript((key) => {
    // Once per tab: a reload must find the saved taps where the tablet left them
    if (!sessionStorage.getItem("e2e-set-up")) {
      localStorage.setItem("ordorago:device-key", key);
      sessionStorage.setItem("e2e-set-up", "1");
    }
  }, KEY);
});

/** A fresh number for each test, so engines running in parallel never share an order. */
const freshNumber = () => String(100 + Math.floor(Math.random() * 800));

async function type(page: Page, number: string) {
  const keypad = page.getByRole("complementary", { name: "Order number" });
  await keypad.getByRole("button", { name: "Clear" }).click();
  for (const d of number) await keypad.getByRole("button", { name: d, exact: true }).click();
  return keypad;
}

test("timing: 34 then READY puts the server's window on the card at once", async ({
  page,
  browserName,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/staff");
  await expect(page.getByText("Live")).toBeVisible();
  const number = freshNumber();
  const keypad = await type(page, number);
  const started = Date.now();
  await keypad.getByRole("button", { name: "READY" }).click();
  const padded = number.padStart(3, "0");
  // The window on the card, or already over on a slow machine: READY was taken either way
  await expect(
    page.getByRole("article", { name: new RegExp(`Order ${padded}, (READY in|ready)`) }),
  ).toBeVisible();
  const elapsed = Date.now() - started;
  test.info().annotations.push({
    type: "timing",
    description: `READY pressed to window shown: ${elapsed} ms`,
  });
  if (browserName === "chromium") expect(elapsed).toBeLessThan(1_500);
  // The window ends on the server, and the card moves to Ready by itself
  const ready = page.getByRole("region", { name: /^Ready/ });
  await expect(ready.getByRole("article", { name: `Order ${padded}, ready` })).toBeVisible({
    timeout: 8_000,
  });
  expect(errors).toEqual([]);
});

test("the Undo bar after Collected stays one line and covers no other order", async ({ page }) => {
  await page.goto("/staff");
  await expect(page.getByText("Live")).toBeVisible();
  const first = freshNumber().padStart(3, "0");
  let second = freshNumber().padStart(3, "0");
  while (second === first) second = freshNumber().padStart(3, "0");
  // The first order is ready, the second still waits
  await page.request.post(
    `http://127.0.0.1:4199/v1/branches/e2e00000-0000-4000-8000-000000000001/orders`,
    { headers: { authorization: `Device ${KEY}` }, data: { number: first, ready: true } },
  );
  await page.request.post(
    `http://127.0.0.1:4199/v1/branches/e2e00000-0000-4000-8000-000000000001/orders`,
    { headers: { authorization: `Device ${KEY}` }, data: { number: second } },
  );
  const ready = page.getByRole("article", { name: `Order ${first}, ready` });
  await expect(ready).toBeVisible({ timeout: 8_000 });
  await ready.getByRole("button", { name: "Collected" }).click();
  const bar = page.getByRole("status").filter({ hasText: `${first} collected` });
  await expect(bar).toBeVisible();
  // Staging, 2026-12-13: on a wide screen the bar grew as tall as the keypad and hid the cards
  const box = await bar.boundingBox();
  expect(box?.height).toBeLessThan(100);
  // ...and pushed the keypad down beside it
  const keypad = await page.getByRole("complementary", { name: "Order number" }).boundingBox();
  expect(keypad?.y).toBeLessThan(150);
  // Playwright refuses the click if anything lies on top of the button
  const waiting = page.getByRole("article", { name: `Order ${second}` });
  await waiting.getByRole("button", { name: "READY" }).click({ timeout: 3_000 });
  await expect(
    page.getByRole("article", { name: new RegExp(`Order ${second}, (READY in|ready)`) }),
  ).toBeVisible();
});

test("offline: a tap is saved on the tablet and sent when the connection is back", async ({
  page,
  context,
}) => {
  await page.goto("/staff");
  await expect(page.getByText("Live")).toBeVisible();
  const number = freshNumber();
  const padded = number.padStart(3, "0");
  // An order is open, then the connection drops
  await page.request.post(
    `http://127.0.0.1:4199/v1/branches/e2e00000-0000-4000-8000-000000000001/orders`,
    {
      headers: { authorization: `Device ${KEY}` },
      data: { number: padded },
    },
  );
  const card = page.getByRole("article", { name: `Order ${padded}` });
  await expect(card).toBeVisible();
  await context.setOffline(true);
  await card.getByRole("button", { name: "READY" }).click();
  await expect(page.getByText(/Offline\. Keep working: 1 tap is saved/)).toBeVisible();
  await expect(
    page.getByRole("article", { name: new RegExp(`Order ${padded}\\. READY saved`) }),
  ).toBeVisible();
  // Back online (the unit tests cover a reload keeping saved taps)
  await context.setOffline(false);
  // Back online: the tap goes out and the server's window starts now
  await expect(
    page.getByRole("article", { name: new RegExp(`Order ${padded}, (READY in|ready)`) }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/Offline\. Keep working/)).toBeHidden();
});
