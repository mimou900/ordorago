// The owner pages on phones (decision 50): every page fits a 360 px wide screen without
// sideways scrolling, with long restaurant and location names. Runs in Chromium, WebKit and
// Firefox as phones, against the fake API (a cookie `e2e-owner=<review status>` signs in).
import { expect, test, type Page } from "@playwright/test";

const BRANCH = "b0000000-0000-4000-8000-0000000000e2";

async function signInAs(page: Page, status: "pending" | "approved" | "rejected") {
  await page
    .context()
    .addCookies([{ name: "e2e-owner", value: status, domain: "127.0.0.1", path: "/" }]);
}

/** True when nothing on the page is wider than the screen. */
const fitsWidth = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const width of [360, 390]) {
  test.describe(`${width} px wide`, () => {
    test.use({ viewport: { width, height: 780 } });

    test("the setup guide while we check", async ({ page }) => {
      await signInAs(page, "pending");
      await page.goto("/owner");
      await expect(page.getByRole("heading", { level: 1, name: /^Set up Kepykla/ })).toBeVisible();
      await expect(page.getByText("2 of 6 done")).toBeVisible();
      await expect(page.getByText("We're checking your restaurant")).toBeVisible();
      await expect(page.getByRole("link", { name: "Open the QR stand" })).toBeVisible();
      expect(await fitsWidth(page)).toBe(true);
    });

    test("the setup guide once approved", async ({ page }) => {
      await signInAs(page, "approved");
      await page.goto("/owner");
      await expect(page.getByRole("button", { name: "I've printed it" })).toBeVisible();
      expect(await fitsWidth(page)).toBe(true);
    });

    test("a restaurant we could not check", async ({ page }) => {
      await signInAs(page, "rejected");
      await page.goto("/owner");
      await expect(page.getByRole("link", { name: "Write to support@ordorago.com" })).toBeVisible();
      expect(await fitsWidth(page)).toBe(true);
    });

    for (const [name, path] of [
      ["location settings", `/owner/locations/${BRANCH}`],
      ["staff PINs", `/owner/pins/${BRANCH}`],
      ["QR stand", `/owner/locations/${BRANCH}/stand`],
    ] as const) {
      test(name, async ({ page }) => {
        await signInAs(page, "approved");
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        expect(await fitsWidth(page)).toBe(true);
      });
    }
  });
}
