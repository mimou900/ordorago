import { expect, test, type Page } from "@playwright/test";

// One printed code opens the customer's own order (decision 63, docs/design/counter-code.html).
const PHONES = [
  { width: 320, height: 568 },
  { width: 393, height: 659 },
  // The same phone with its keyboard open, or turned
  { width: 393, height: 380 },
  { width: 768, height: 1024 },
];

const fits = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );

/** Every phone size, then back to an ordinary one. */
async function fitsEverywhere(page: Page) {
  for (const size of PHONES) {
    await page.setViewportSize(size);
    await fits(page);
  }
  await page.setViewportSize({ width: 393, height: 659 });
}
const prepared = (page: Page) => page.getByRole("heading", { name: "Being prepared" });

test("the scan opens the order without a question, and a friend can follow", async ({
  page,
}, info) => {
  await page.goto("/r/scanqr22");
  await expect(prepared(page)).toBeVisible();
  await expect(page.locator(".big")).toContainText("034");
  await fitsEverywhere(page);
  await expect(page.getByRole("button", { name: "Not my number" })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath("opened.png") });
  // No question before it: the language is chosen here, and the order stays
  await page.locator("details.langs summary").click();
  const reloaded = page.waitForEvent("load");
  await page.getByRole("link", { name: "Français" }).click();
  await reloaded;
  await expect(page.getByText("034").first()).toBeVisible();
  await expect(page.locator('[data-action="not-mine"]')).toBeVisible();
  // WebKit keeps the language's Secure cookie only over https, which this test server isn't
  if (!info.project.name.startsWith("webkit"))
    await expect(page.getByRole("heading", { name: "En préparation" })).toBeVisible();
  await page.goto("/r/scanqr22?lang=en");
  await expect(prepared(page)).toBeVisible();
  await page.getByRole("button", { name: "Share with a friend" }).click();
  const code = page.getByRole("img", { name: "QR code to follow order 034" });
  await expect(code).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() => code.evaluate((img) => (img as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: "Send a link" })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath("share.png") });
  await page.getByRole("button", { name: "Back to 034" }).click();
  await expect(prepared(page)).toBeVisible();
});

test("not sure it is theirs: one question, one tap", async ({ page }, info) => {
  await page.goto("/r/scanqr66");
  await expect(page.getByRole("heading", { name: /Is this your order\? 034/ })).toBeVisible();
  await fitsEverywhere(page);
  const yes = page.getByRole("button", { name: "Yes, 034 is mine. Alert me" });
  await expect(yes).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath("ask.png") });
  await yes.click();
  await expect(prepared(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Not my number" })).toHaveCount(0);
});

test("not my number offers the newest three, and the tap on theirs is the last one", async ({
  page,
}, info) => {
  await page.goto("/r/scanqr22");
  await page.getByRole("button", { name: "Not my number" }).click();
  await expect(page.getByRole("heading", { name: "Which one is yours?" })).toBeVisible();
  await fitsEverywhere(page);
  await expect(page.getByRole("button", { name: "Type my number" })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath("pick.png") });
  await page.getByRole("button", { name: "033", exact: true }).click();
  await expect(prepared(page)).toBeVisible();
  await expect(page.locator(".big")).toContainText("033");
});

test("too early: it says so, and the number can be typed", async ({ page }, info) => {
  await page.goto("/r/scanqr44");
  await expect(page.getByRole("heading", { name: "Almost there" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("early.png") });
  await page.getByRole("button", { name: "Type my number" }).click();
  await expect(page.getByLabel("Order number")).toBeFocused();
});

test("staff: skip who doesn't scan, or turn the order's own code round", async ({ page }, info) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("ordorago:device-key", "p".repeat(43));
    window.localStorage.setItem("ordorago:staff-practice", "1");
  });
  await page.setViewportSize({ width: 393, height: 659 });
  // Its own numbers: browsers share the fake server
  const base =
    700 +
    ["chromium", "webkit", "firefox"].findIndex((b) => info.project.name.startsWith(b)) * 20 +
    info.retry * 5;
  const [first, second, third] = [base, base + 1, base + 2].map(String);
  await page.goto("/staff");
  await page.getByRole("button", { name: "Other number" }).click();
  for (const d of first as string)
    await page.getByRole("dialog").getByRole("button", { name: d, exact: true }).click();
  await page
    .getByRole("button", { name: `+ New order ${first}` })
    .last()
    .click();
  const line = (number: string | undefined) =>
    page.getByRole("region", { name: `${number} The customer hasn’t scanned yet` });
  await expect(line(first)).toBeVisible();
  // The next order takes the place of the one nobody scanned
  await page.getByRole("button", { name: `+ New order ${second}` }).click();
  await expect(line(second)).toBeVisible();
  await expect(page.getByRole("button", { name: `+ New order ${third}` })).toBeInViewport({
    ratio: 1,
  });
  await fits(page);
  await page.screenshot({ path: info.outputPath("staff.png") });
  await page.getByRole("button", { name: "Show QR code" }).click();
  await expect(page.getByRole("dialog")).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("img", { name: /QR code for order/ })).toBeVisible();
  await page.screenshot({ path: info.outputPath("code.png") });
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("only inside: at home it opens nothing, at the counter it does (decision 72)", async ({
  page,
  context,
}, info) => {
  await context.grantPermissions(["geolocation"]).catch(() => undefined);
  await context.setGeolocation({ latitude: 54.75, longitude: 25.28, accuracy: 20 });
  // The page may ask; the pages around it still may not
  const res = await page.goto("/r/scanqr55");
  expect(res?.headers()["permissions-policy"]).toContain("geolocation=(self)");
  const far = page.getByRole("heading", { name: "You’re not in the restaurant" });
  const ask = page.getByRole("button", { name: "Yes, I’m here" });
  // A browser that says "allowed before" is not asked again
  await expect(far.or(ask)).toBeVisible();
  if (await ask.isVisible()) await ask.click();
  await expect(far).toBeVisible();
  for (const size of PHONES) {
    await page.setViewportSize(size);
    await fits(page);
  }
  await page.setViewportSize({ width: 393, height: 659 });
  await page.screenshot({ path: info.outputPath("far.png") });
  await context.setGeolocation({ latitude: 54.69, longitude: 25.28, accuracy: 20 });
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(prepared(page)).toBeVisible();
  await expect(page.locator(".big")).toContainText("034");
});
