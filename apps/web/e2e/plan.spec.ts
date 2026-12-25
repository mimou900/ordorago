// The free days, the order count and a restaurant that comes back (decision 64,
// docs/design/counter-and-team.html), on a phone, a tablet and a computer.
import { expect, test, type Page } from "@playwright/test";

async function as(page: Page, plan: "new" | "trial" | "free", lang = "en") {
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
    const pill = page.getByRole("link", { name: "24 free days left" });
    await expect(pill).toBeVisible();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath("home.png") });
    await pill.click();
    await expect(page.getByText("62 of 100 today")).toBeVisible();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath("count.png") });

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

test("on Free the count is for the month", async ({ page }) => {
  await as(page, "free");
  await page.goto("/owner/plan");
  await expect(page.getByText("62 of 300 this month")).toBeVisible();
});
