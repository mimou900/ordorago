// The staff screen (docs/design/staff-rush.html) in Chromium, WebKit and Firefox, against
// the fake API.
//   The timing run: a person needs about 1.5 s to type "34" and press READY, so the screen
//   has 1.5 s to show Undo on the number for the whole thing to fit in 3 s. Asserted in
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
      localStorage.setItem("ordorago:staff-practice", "1");
      sessionStorage.setItem("e2e-set-up", "1");
    }
  }, KEY);
});

/** A fresh number for each test, so engines running in parallel never share an order. */
// Below 700: order-qr.spec.ts needs its 777 untouched, and the fake API is shared
const freshNumber = () => String(100 + Math.floor(Math.random() * 600));

const ORDERS = "http://127.0.0.1:4199/v1/branches/e2e00000-0000-4000-8000-000000000001/orders";
const order = (page: Page, number: string, state = "") =>
  page.getByRole("button", { name: new RegExp(`^Order ${number}${state}`) });

/** Any number, on the screen's own keys. */
async function type(page: Page, number: string) {
  await page.getByRole("button", { name: "Other number" }).click();
  const pad = page.getByRole("dialog", { name: "Other number" });
  for (const d of number) await pad.getByRole("button", { name: d, exact: true }).click();
  return pad;
}

test("timing: 34 then READY shows the number with Undo at once", async ({ page, browserName }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/staff");
  await expect(page.getByText("Live")).toBeVisible();
  const number = freshNumber();
  const pad = await type(page, number);
  const started = Date.now();
  await pad.getByRole("button", { name: "Food is ready" }).click();
  // Undo on the number, or the window already over on a slow machine: READY was taken either way
  await expect(order(page, number, ", (about to be ready|ready)")).toBeVisible();
  const elapsed = Date.now() - started;
  test.info().annotations.push({
    type: "timing",
    description: `READY pressed to window shown: ${elapsed} ms`,
  });
  if (browserName === "chromium") expect(elapsed).toBeLessThan(1_500);
  // The window ends on the server, and the number moves to Ready by itself
  const ready = page.getByRole("region", { name: /^Ready/ });
  await expect(ready.getByRole("button", { name: `Order ${number}, ready` })).toBeVisible({
    timeout: 8_000,
  });
  expect(errors).toEqual([]);
});

test("the Undo after an order is given stays one line and covers no other order", async ({
  page,
}) => {
  await page.goto("/staff");
  await expect(page.getByText("Live")).toBeVisible();
  const first = freshNumber();
  let second = freshNumber();
  while (second === first) second = freshNumber();
  const headers = { authorization: `Device ${KEY}` };
  // The first order is ready, the second still waits
  await page.request.post(ORDERS, { headers, data: { number: first, ready: true } });
  await page.request.post(ORDERS, { headers, data: { number: second } });
  await expect(order(page, first, ", ready")).toBeVisible({ timeout: 8_000 });
  await order(page, first, ", ready").click();
  const line = page.locator(".staff-say");
  const before = await line.boundingBox();
  await expect(line.getByText("Given to the customer")).toBeVisible();
  await expect(line.getByRole("button", { name: "Undo" })).toBeVisible();
  // The line never moves the orders
  expect(await line.boundingBox()).toEqual(before);
  expect(before?.height).toBeLessThan(100);
  // Playwright refuses the click if anything lies on top of the number
  await order(page, second).click({ timeout: 3_000 });
  await expect(order(page, second, ", (about to be ready|ready)")).toBeVisible();
});

test("offline: a tap is saved on the tablet and sent when the connection is back", async ({
  page,
  context,
}) => {
  await page.goto("/staff");
  await expect(page.getByText("Live")).toBeVisible();
  const number = freshNumber();
  // An order is open, then the connection drops
  await page.request.post(ORDERS, {
    headers: { authorization: `Device ${KEY}` },
    data: { number },
  });
  await expect(order(page, number)).toBeVisible();
  await context.setOffline(true);
  await order(page, number).click();
  await expect(page.getByText("No internet. Keep working (1)")).toBeVisible();
  await expect(order(page, number, "\\. READY saved")).toBeVisible();
  // Back online (the unit tests cover a reload keeping saved taps)
  await context.setOffline(false);
  // Back online: the tap goes out and the server's window starts now
  await expect(order(page, number, ", (about to be ready|ready)")).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText(/No internet\. Keep working/)).toBeHidden();
});

/** An order as the stream sends it, `minutes` old. */
const row = (i: number, minutes: number, ready: boolean) => ({
  id: `rush-${i}`,
  number: String(100 + i),
  status: ready ? "READY" : "WAITING",
  createdAt: new Date(Date.now() - minutes * 60_000).toISOString(),
  readyPendingUntil: null,
  readyAt: ready ? new Date(Date.now() - (60 - i) * 1_000).toISOString() : null,
  acknowledgedAt: null,
  collectedAt: null,
  onTheWay: ready && i % 3 === 0,
  recalled: false,
  closedAt: null,
});

for (const [name, width, height] of [
  ["computer", 1920, 1080],
  ["tablet", 1180, 820],
  ["upright tablet", 768, 1024],
  ["phone", 393, 852],
  ["phone with its browser bars", 393, 660],
] as const) {
  test(`78 orders in a rush on a ${name}: every number can be reached and pressed`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const orders = Array.from({ length: 78 }, (_, i) => row(i, 40 - i / 2, i < 18));
    await page.route("**/v1/branches/*/stream", (route) =>
      route.fulfill({
        headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*" },
        body: `event: queue\ndata: ${JSON.stringify({ orders })}\n\n`,
      }),
    );
    await page.goto("/staff");
    await expect(order(page, "177")).toBeVisible();
    const problems = await page.evaluate(() => {
      const found: string[] = [];
      const root = document.documentElement;
      if (root.scrollWidth > window.innerWidth) found.push("scrolls sideways");
      if (root.scrollHeight > window.innerHeight + 1) found.push("the page itself scrolls");
      for (const el of document.querySelectorAll<HTMLElement>(
        ".staff-lists li button, .staff-bar button, .staff-say button, header button, header select",
      )) {
        // The closed language menu's own choices don't count
        if (!el.checkVisibility()) continue;
        const box = el.getBoundingClientRect();
        const what = el.getAttribute("aria-label") ?? el.textContent;
        if (box.width < 64 || box.height < 64) found.push(`too small: ${what}`);
        if (el.scrollWidth > el.clientWidth + 1) found.push(`cut off: ${what}`);
      }
      const bar = document.querySelector(".staff-bar")?.getBoundingClientRect();
      if (!bar || bar.bottom > window.innerHeight) found.push("the buttons are off screen");
      return found;
    });
    expect(problems).toEqual([]);
    // Lime is ready, amber is late
    await expect(order(page, "101")).toHaveCSS("background-color", "rgb(200, 240, 49)");
    await expect(order(page, "118")).toHaveCSS("background-color", "rgb(242, 182, 77)");
    // A number far down the list is found by typing it
    const pad = await type(page, "177");
    await expect(pad.getByText(/^Preparing, \d+ min$/)).toBeVisible();
    const go = pad.getByRole("button", { name: "Food is ready" });
    await expect(go).toBeInViewport({ ratio: 1 });
    expect((await go.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(64);
  });
}

for (const [name, width, height] of [
  ["tablet", 1180, 820],
  ["phone", 393, 660],
  ["phone on its side", 852, 393],
] as const) {
  test(`the practice on a ${name}: four taps, nothing is sent`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const sent: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && /\/v1\//.test(r.url())) sent.push(r.url());
    });
    await page.goto("/staff");
    await expect(page.getByText("Live")).toBeVisible();
    const how = page.getByRole("button", { name: "How it works" });
    if (!(await how.isVisible())) await page.getByRole("button", { name: "Menu" }).click();
    await how.click();
    await page.getByRole("button", { name: "Start practice" }).click();
    await page.getByRole("button", { name: "+ New order 043" }).click();
    await order(page, "041").click();
    // The time to undo stays visible with reduced motion
    await expect(page.locator(".staff-time").first()).toBeVisible();
    await page.getByRole("button", { name: "Next" }).click();
    await page.locator(".staff-say").getByRole("button", { name: "Undo" }).click();
    await info.attach("practice", { body: await page.screenshot(), contentType: "image/png" });
    await order(page, "041", ", ready").click();
    await page.getByRole("button", { name: "Start working" }).click();
    await expect(page.getByRole("button", { name: "Other number" })).toBeVisible();
    expect(sent).toEqual([]);
  });
}

for (const [name, width, height] of [
  ["tablet", 1180, 820],
  ["upright tablet", 768, 1024],
  ["phone", 360, 640],
  ["phone on its side", 852, 393],
] as const) {
  test(`Problem? on a ${name}: too early goes back, nobody came closes`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await page.goto("/staff");
    await expect(page.getByText("Live")).toBeVisible();
    const numbers = [freshNumber(), freshNumber()] as const;
    for (const number of numbers) {
      await (await type(page, number)).getByRole("button", { name: "Food is ready" }).click();
      await expect(order(page, number, ", ready")).toBeVisible({ timeout: 20_000 });
    }
    const steps = [
      [/^The food isn’t ready yet/, "Which number isn’t ready?"],
      [/^The customer never came/, "Who never came?"],
    ] as const;
    for (const [i, [what, which]] of steps.entries()) {
      await page.getByRole("button", { name: "Problem?" }).click();
      const first = page.getByRole("dialog", { name: "What happened?" });
      await info.attach("what happened", {
        body: await page.screenshot(),
        contentType: "image/png",
      });
      await first.getByRole("button", { name: what }).click();
      const pick = page
        .getByRole("dialog", { name: which })
        .getByRole("button", { name: `Order ${numbers[i]}, ready for` });
      const box = await pick.boundingBox();
      expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(64);
      await info.attach("which number", {
        body: await page.screenshot(),
        contentType: "image/png",
      });
      await pick.click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
    await expect(order(page, numbers[0], ", taken back")).toBeVisible();
    await expect(order(page, numbers[1])).toHaveCount(0);
  });
}
