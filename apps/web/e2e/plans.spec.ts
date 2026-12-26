import { expect, test, type Page } from "@playwright/test";

// Choosing a plan and seeing it (decision 71), on small phones and in every live language
const URL = "http://127.0.0.1:3199";
async function owner(page: Page, billing: string, plan = "trial") {
  await page.context().addCookies(
    Object.entries({
      "e2e-owner": "approved",
      "e2e-shop": "pizza",
      "e2e-plan": plan,
      "e2e-billing": billing,
    }).map(([name, value]) => ({ name, value, url: URL })),
  );
}
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const locale of ["en", "fr", "lt"]) {
  test.describe(locale, () => {
    test.use({ locale, viewport: { width: 320, height: 640 } });

    test("choosing: free first, €0 today and the real first payment", async ({ page }, info) => {
      await owner(page, "choose", "new");
      await page.goto("/owner/plans?setup=1");
      const go = page.locator(".plans-go .shop-go");
      await expect(go).toBeEnabled();
      await expect(page.locator(".plans-sum b")).toHaveText(/0/);
      // The free days are the headline, and every plan starts at nothing (decision 80)
      await expect(page.getByRole("heading", { level: 1 })).toContainText("30");
      await expect(page.locator(".plan-price b")).toHaveText([/0/, /0/, /0/]);
      expect((await go.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      expect(await fits(page)).toBe(true);
      await page.screenshot({ path: info.outputPath("choose.png"), fullPage: true });
    });

    for (const state of ["saved", "failed"]) {
      test(`the plan they have, ${state}`, async ({ page }) => {
        await owner(page, state);
        await page.goto("/owner/plans");
        await expect(page.getByText("4242")).toBeVisible();
        expect(await fits(page)).toBe(true);
      });
    }
  });
}
