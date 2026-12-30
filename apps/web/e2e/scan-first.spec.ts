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
