import { expect, test, type Browser, type Page } from "@playwright/test";

// The customer scans first and the counter accepts (docs/design/scan-first.html, decision 91).
const letters = () =>
  Array.from({ length: 3 }, () => "abcdefghjkmnpqrstuvwxyz"[Math.floor(Math.random() * 23)]).join(
    "",
  );

async function tablet(browser: Browser, word: string, viewport: { width: number; height: number }) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript(
    (key) => {
      localStorage.setItem("ordorago:device-key", key);
      localStorage.setItem("ordorago:staff-practice", "1");
    },
    word.padEnd(43, "-"),
  );
  const page = await context.newPage();
  await page.goto("/staff");
  await expect(page.getByText("Live")).toBeVisible();
  return page;
}
const fits = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
const shows = (page: Page, number: string) =>
  page.getByRole("heading", { name: `${number} Show this number at the counter` });

test("scan, accept, ready, collected: the phone needs no button until the food is there", async ({
  page,
  browser,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const word = `first${letters()}`;
  const staff = await tablet(browser, word, { width: 1180, height: 820 });
  staff.on("pageerror", (e) => errors.push(e.message));
  await expect(staff.getByText("Ask the customer to scan the code")).toBeVisible();

  await page.goto(`/r/${word}`);
  await expect(shows(page, "43")).toBeVisible();
  // The number is there at once; the bell is the only thing to touch
  await expect(page.getByRole("button")).toHaveCount(1);
  for (const size of [
    { width: 320, height: 568 },
    { width: 844, height: 390 },
    { width: 768, height: 1024 },
    { width: 393, height: 659 },
  ]) {
    await page.setViewportSize(size);
    await fits(page);
    await expect(page.getByRole("button", { name: "Tap so your phone rings" })).toBeInViewport({
      ratio: 1,
    });
  }
  await page.screenshot({ path: info.outputPath("phone-number.png") });
  // One touch, anywhere
  await page.locator("body").click({ position: { x: 100, y: 500 } });
  await expect(page.locator(".sound-line")).toHaveText(
    "Your phone will ring. Keep this page open.",
  );
  // The same number after a reload
  await page.reload();
  await expect(shows(page, "43")).toBeVisible();

  const number = staff.getByRole("button", { name: "Number 43 at the counter. Accept" });
  await expect(number).toBeVisible();
  expect((await number.boundingBox())?.height).toBeGreaterThanOrEqual(64);
  await staff.screenshot({ path: info.outputPath("staff-new.png") });
  await number.click();
  await expect(page.getByRole("heading", { name: "Being prepared" })).toBeVisible();
  await expect(staff.getByRole("region", { name: /^Preparing 1/ })).toBeVisible();
  await staff.screenshot({ path: info.outputPath("staff-accepted.png") });

  await staff.getByRole("button", { name: /^Order 43/ }).click();
  await expect(page.getByRole("heading", { name: "Your order is ready!" })).toBeVisible();
  await staff.getByRole("button", { name: "Order 43, ready. Mark collected" }).click();
  await expect(page.getByRole("heading", { name: "Enjoy your meal!" })).toBeVisible();
  expect(errors).toEqual([]);
  await staff.context().close();
});

// Decision 95: the phone that scanned is remembered, and only a yes makes a new order
test("rated, refreshed, scanned again: the same last page; a new number only after a yes", async ({
  page,
  browser,
}, info) => {
  const word = `first${letters()}`;
  const scans: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/scan")) scans.push(r.url());
  });
  const staff = await tablet(browser, word, { width: 1180, height: 820 });
  await page.setViewportSize({ width: 393, height: 659 });
  await page.goto(`/r/${word}`);
  await expect(shows(page, "43")).toBeVisible();
  // The bell stays until the sound is really awake: some browsers need a second tap
  const bell = page.getByRole("button", { name: "Tap so your phone rings" });
  await expect(async () => {
    if (await bell.isVisible()) await bell.click();
    await expect(page.locator(".sound-line")).toBeVisible({ timeout: 2_000 });
  }).toPass();
  await staff.getByRole("button", { name: /^Number 43/ }).click();
  await expect(page.getByRole("heading", { name: "Being prepared" })).toBeVisible();

  // Sharing is a button they can't miss, on every phone
  const share = page.getByRole("button", { name: "Share with a friend" });
  for (const size of [
    { width: 320, height: 568 },
    { width: 844, height: 390 },
    { width: 393, height: 659 },
  ]) {
    await page.setViewportSize(size);
    await fits(page);
    expect((await share.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    if (size.height > size.width)
      expect(
        await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
        `${size.width} x ${size.height}`,
      ).toBeLessThanOrEqual(0);
  }
  await expect(share).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath("preparing-share.png") });
  await share.click();
  await expect(page.getByRole("img", { name: /QR code to follow order/ })).toBeVisible();
  await page.screenshot({ path: info.outputPath("share.png") });
  await page.getByRole("button", { name: "Back to 43" }).click();

  // One more order while the first is prepared: asked first, and No changes nothing
  await page.getByRole("button", { name: "Add another order" }).click();
  await expect(page.getByRole("heading", { name: "Start a new order?" })).toBeVisible();
  await page.getByRole("button", { name: "No, go back" }).click();
  await expect(page.getByRole("heading", { name: "Being prepared" })).toBeVisible();

  await staff.getByRole("button", { name: /^Order 43/ }).click();
  await expect(page.getByRole("heading", { name: "Your order is ready!" })).toBeVisible();
  await staff.getByRole("button", { name: "Order 43, ready. Mark collected" }).click();
  await expect(page.getByRole("heading", { name: "Enjoy your meal!" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("collected.png") });
  await page.locator(".stars label").nth(4).click();
  const thanks = page.getByRole("heading", { name: "Thank you!" });
  await expect(thanks).toBeVisible();

  await page.reload();
  await expect(thanks).toBeVisible();
  await page.goto(`/r/${word}`);
  await expect(thanks).toBeVisible();
  await expect(page.getByText("Kebab House will see your rating.")).toBeVisible();
  await fits(page);
  await page.screenshot({ path: info.outputPath("last-page.png") });
  // The same phone, a second tab
  const tab = await page.context().newPage();
  await tab.goto(`/r/${word}`);
  await expect(tab.getByRole("heading", { name: "Thank you!" })).toBeVisible();
  await tab.close();

  await page.getByRole("button", { name: "Order again" }).click();
  await expect(page.getByRole("heading", { name: "Start a new order?" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("order-again.png") });
  await page.getByRole("button", { name: "No, go back" }).click();
  await expect(thanks).toBeVisible();
  expect(scans).toHaveLength(1);
  await page.getByRole("button", { name: "Order again" }).click();
  await page.getByRole("button", { name: "Yes, new order" }).click();
  await expect(shows(page, "44")).toBeVisible();
  // And that one is remembered in turn
  await page.reload();
  await expect(shows(page, "44")).toBeVisible();
  expect(scans).toHaveLength(2);

  // Another phone (or browser) is somebody else: its own number, and nothing until staff accept
  const other = await browser.newPage();
  await other.goto(`/r/${word}`);
  await expect(shows(other, "45")).toBeVisible();
  await expect(staff.getByRole("button", { name: /^Number 45/ })).toBeVisible();
  await other.close();
  await staff.context().close();
});

for (const lang of ["en", "lt", "fr"]) {
  test(`${lang}: sharing, the last page and "order again" fit every phone`, async ({
    page,
    browser,
  }, info) => {
    const word = `first${letters()}`;
    const everywhere = async (what: string) => {
      for (const [width, height] of [
        [320, 568],
        [360, 560],
        [375, 553],
        [393, 660],
        [430, 740],
      ] as const) {
        await page.setViewportSize({ width, height });
        await page.evaluate(() => document.fonts.ready);
        const over = await page.evaluate(() => [
          document.documentElement.scrollWidth - window.innerWidth,
          document.documentElement.scrollHeight - window.innerHeight,
        ]);
        expect(over, `${what} at ${width} x ${height}`).toEqual([0, 0]);
      }
      await page.setViewportSize({ width: 320, height: 568 });
      await page.screenshot({ path: info.outputPath(`${what}.png`) });
    };
    await page.goto(`/r/${word}?lang=${lang}`);
    await expect(page.locator(".show .big")).toHaveText("43");
    const staff = await tablet(browser, word, { width: 1180, height: 820 });
    await staff.getByRole("button", { name: /^Number 43/ }).click();
    await expect(page.locator('[data-action="share"]')).toBeVisible();
    await everywhere("preparing, untouched");
    await page.locator("h1").click();
    await expect(page.locator(".card.alert")).toBeVisible();
    await everywhere("preparing");
    await staff.getByRole("button", { name: /^Order 43/ }).click();
    await expect(page.locator(".screen.ready")).toBeVisible();
    // Nobody had touched the phone when it was accepted: the counter calls it out as well
    await staff.getByRole("button", { name: /^43 is ready/ }).click();
    await expect(page.locator(".stars")).toBeVisible();
    await everywhere("collected");
    await page.locator('[data-action="later"]').click();
    await everywhere("last page");
    await page.locator('[data-action="add"]').click();
    await everywhere("order again");
    await staff.context().close();
  });
}

test("the practice shows this way: accept, READY, undo, collected; nothing is sent", async ({
  browser,
}, info) => {
  const staff = await tablet(browser, `first${letters()}`, { width: 390, height: 844 });
  const sent: string[] = [];
  staff.on("request", (r) => {
    if (r.method() === "POST" && /\/v1\//.test(r.url())) sent.push(r.url());
  });
  const how = staff.getByRole("button", { name: "How it works" });
  if (!(await how.isVisible())) await staff.getByRole("button", { name: "Menu" }).click();
  await how.click();
  await staff.getByRole("button", { name: "Start practice" }).click();
  await fits(staff);
  await staff.screenshot({ path: info.outputPath("practice-first.png") });
  await staff.getByRole("button", { name: "Number 043 at the counter. Accept" }).click();
  await staff.getByRole("button", { name: /^Order 041/ }).click();
  await staff.getByRole("button", { name: "Next" }).click();
  await staff.locator(".staff-say").getByRole("button", { name: "Undo" }).click();
  await staff.getByRole("button", { name: /^Order 041, ready/ }).click();
  await staff.getByRole("button", { name: "Start working" }).click();
  await expect(staff.getByText("Ask the customer to scan the code")).toBeVisible();
  expect(sent).toEqual([]);
  await staff.context().close();
});

test("a phone nobody touched is called out; somebody without a phone gets a number", async ({
  page,
  browser,
}, info) => {
  const word = `first${letters()}`;
  await page.goto(`/r/${word}`);
  await expect(shows(page, "43")).toBeVisible();
  const staff = await tablet(browser, word, { width: 390, height: 844 });
  await fits(staff);
  await staff.getByRole("button", { name: "+ Customer without a phone" }).click();
  await expect(staff.locator("#main").getByText("Tell the customer this number")).toBeVisible();
  await staff.getByRole("button", { name: /^Number 43/ }).click();
  await staff.getByRole("button", { name: /^Order 43/ }).click();
  await expect(
    staff.locator("#main").getByText("Their phone is silent. Call the number out loud"),
  ).toBeVisible();
  await expect(staff.getByRole("button", { name: /^43 is ready/ })).toBeVisible();
  await fits(staff);
  await staff.screenshot({ path: info.outputPath("staff-phone.png") });
  await staff.context().close();
});

test("a slip at the counter: undo, and the phone shows its number again", async ({
  page,
  browser,
}) => {
  const word = `first${letters()}`;
  await page.goto(`/r/${word}`);
  const staff = await tablet(browser, word, { width: 1024, height: 768 });
  await staff.getByRole("button", { name: /^Number 43/ }).click();
  await staff.getByRole("button", { name: "Undo" }).click();
  await expect(staff.getByRole("button", { name: /^Number 43/ })).toBeVisible();
  await expect(shows(page, "43")).toBeVisible();
  await staff.context().close();
});
