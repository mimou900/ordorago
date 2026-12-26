// The free days, the order count and a restaurant that comes back (decision 64,
// docs/design/counter-and-team.html), on a phone, a tablet and a computer.
import { expect, test, type Page } from "@playwright/test";

async function as(page: Page, plan: "pilot" | "new" | "trial" | "free" | "over", lang = "en") {
  const cookie = { domain: "127.0.0.1", path: "/" };
  await page.context().addCookies([
    { name: "e2e-owner", value: "approved", ...cookie },
    { name: "e2e-shop", value: "kebab", ...cookie },
    { name: "e2e-plan", value: plan, ...cookie },
    { name: "NEXT_LOCALE", value: lang, ...cookie },
  ]);
}
const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

for (const [what, width, height] of [
  ["phone", 393, 780],
  ["tablet", 820, 1180],
  ["computer", 1280, 800],
] as const) {
  test(`home, count and welcome back on a ${what}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await as(page, "trial");
    await page.goto("/owner");
    const mine = page.getByRole("link", { name: /Your plan.*24 free days left.*See plans/ });
    await expect(mine).toBeVisible();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath("home.png") });
    await page.getByRole("button", { name: "My account" }).click();
    await page.getByRole("link", { name: "Your plan", exact: true }).click();
    await expect(page.getByText("62 of 100 today")).toBeVisible();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath("count.png") });

    await page.getByRole("link", { name: "See plans" }).click();
    await expect(page.getByRole("heading", { name: "Keep it ringing" })).toBeVisible();
    await expect(page.getByText("€1,416")).toBeVisible();
    await page.getByText("Up to 100 orders a day").click();
    await expect(page.getByText("€456")).toBeVisible();
    await page.getByText("1 year", { exact: true }).click();
    await expect(page.getByText("Then €348 a year")).toBeVisible();
    // Paying waits for the Stripe account: nothing on the page can charge anyone
    await expect(page.getByText("You can’t pay here yet.")).toBeVisible();
    await expect(page.getByRole("button")).toHaveCount(0);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath("plans.png") });

    await as(page, "over", "fr");
    await page.goto("/owner");
    await expect(page).toHaveURL(/\/owner\/over$/);
    await page.screenshot({ path: info.outputPath("over.png") });
    // Said once, then the home opens as usual
    await page.getByRole("link", { name: "Rester gratuit" }).click();
    await expect(page).toHaveURL(/\/owner$/);

    await as(page, "new", "lt");
    await page.goto("/owner");
    await expect(page).toHaveURL(/\/owner\/welcome$/);
    for (const button of await page.locator(".shop-end button").all()) {
      await expect(button).toBeInViewport({ ratio: 1 });
      expect((await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath("welcome.png") });
  });
}

for (const [lang, words] of [
  ["en", /No limits.*See plans/],
  ["fr", /Sans limite.*Voir les offres/],
  ["lt", /Be limito.*Žiūrėti planus/],
] as const) {
  test(`${lang}: a restaurant from before the plans finds them`, async ({ page }, info) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await as(page, "pilot", lang);
    await page.goto("/owner");
    const row = page.getByRole("link", { name: words });
    await expect(row).toBeVisible();
    expect((await row.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath("home.png"), fullPage: true });
    await row.click();
    await expect(page).toHaveURL(/\/owner\/plans\?restaurant=/);
    await expect(page.locator(".plans-terms")).toBeVisible();
    await page.screenshot({ path: info.outputPath("plans.png"), fullPage: true });
  });
}

for (const [what, width, height] of [
  ["small phone", 320, 640],
  ["phone", 393, 780],
  ["computer", 1280, 800],
] as const) {
  test(`a day with 900 orders on a ${what}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await as(page, "trial", "fr");
    await page
      .context()
      .addCookies([{ name: "e2e-busy", value: "1", domain: "127.0.0.1", path: "/" }]);
    await page.goto("/owner");
    await expect(page.locator(".shop-many li")).toHaveText(["138en attente", "26prêtes"]);
    await expect(page.locator(".shop-today")).toContainText("900");
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath("busy.png"), fullPage: true });
  });
}

for (const [state, words, above] of [
  ["choose", /24 free days left.*See plans/, true],
  ["saved", /Your plan.*Pro.*Change the plan/, false],
  ["paying", /Your plan.*Pro.*Card and invoices/, false],
  ["failed", /payment didn’t go through.*Card and invoices/, true],
] as const) {
  test(`the plan line, ${state}: first only while something is open`, async ({ page }, info) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await as(page, "trial");
    await page
      .context()
      .addCookies([{ name: "e2e-billing", value: state, domain: "127.0.0.1", path: "/" }]);
    await page.goto("/owner");
    const plan = await page.getByRole("link", { name: words }).boundingBox();
    const orders = await page.locator(".shop-live").boundingBox();
    expect((plan?.y ?? 0) < (orders?.y ?? 0)).toBe(above);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath("line.png"), fullPage: true });
  });
}

for (const [shop, width] of [
  ["kebab", 1280],
  ["kebab", 1000],
  ["kebab", 393],
  ["", 1280],
  ["", 393],
] as const) {
  test(`the account button never covers the plan: ${shop || "setting up"}, ${width} px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 800 });
    await as(page, "trial");
    await page
      .context()
      .addCookies([{ name: "e2e-shop", value: shop, domain: "127.0.0.1", path: "/" }]);
    await page.goto("/owner");
    const plan = await page.getByRole("link", { name: /24 free days left/ }).boundingBox();
    const account = await page.getByRole("button", { name: "My account" }).boundingBox();
    if (!plan || !account) throw new Error("not on the page");
    const apart =
      plan.x + plan.width <= account.x ||
      plan.y >= account.y + account.height ||
      plan.y + plan.height <= account.y;
    expect(apart).toBe(true);
    await page.screenshot({ path: info.outputPath("account.png") });
  });
}

test("on Free the count is for the month", async ({ page }) => {
  await as(page, "free");
  await page.goto("/owner/plan");
  await expect(page.getByText("62 of 300 this month")).toBeVisible();
});
