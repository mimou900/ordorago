// The settings, the tablet's own setup and the photo pages around them, on the sizes people hold.
import { expect, test, type Page } from "@playwright/test";

const BRANCH = "b0000000-0000-4000-8000-0000000000e2";
const url = "http://127.0.0.1:3199";

const asOwner = (page: Page) =>
  page.context().addCookies([
    { name: "e2e-owner", value: "approved", url },
    { name: "e2e-shop", value: "pizza", url },
  ]);
const fitsWidth = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const [size, width, height] of [
  ["small phone", 320, 568],
  ["phone with its keyboard open", 393, 431],
  ["tablet", 820, 1180],
  ["computer", 1440, 900],
] as const) {
  test(`every rebuilt screen fits a ${size}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await asOwner(page);
    for (const path of [
      `/owner/locations/${BRANCH}`,
      `/owner/locations/${BRANCH}/stand`,
      "/staff/setup",
      "/staff",
      `/invite/${"t".repeat(43)}`,
      "/invite/used",
      "/nothing-here",
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 }).first(), path).toBeVisible();
      expect(await fitsWidth(page), path).toBe(true);
    }
  });
}

test("the settings open one card at a time, and Save comes with the first change", async ({
  page,
}) => {
  await asOwner(page);
  await page.goto(`/owner/locations/${BRANCH}`);
  const save = page.getByRole("button", { name: "Save changes" });
  await page.locator("summary", { hasText: "Details" }).click();
  await expect(page.getByLabel("Location name")).toBeVisible();
  await expect(save).toBeHidden();
  await page.getByLabel("Location name").fill("Senamiestis");
  await expect(save).toBeInViewport();
  await page.locator("summary", { hasText: "Reviews and social" }).click();
  await expect(page.getByLabel("Instagram")).toBeVisible();
  await expect(page.getByLabel("Location name")).toBeHidden();
  expect(await fitsWidth(page)).toBe(true);
});

test("an address that leads nowhere says so and shows the way back", async ({ page }) => {
  const response = await page.goto("/nothing-here");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "This page isn't here" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Go to the start" })).toHaveAttribute("href", "/");
});
