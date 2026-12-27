// A new tablet: it types the owner's six digits, or scans them, and opens the staff screen.
import { expect, test } from "@playwright/test";

test("typing the owner's code opens the orders", async ({ page }) => {
  await page.goto("/staff");
  await page.getByRole("link", { name: "Set up this tablet" }).click();
  await expect(page).toHaveURL(/\/tablet$/);
  const field = page.getByLabel("Type your code");
  await field.fill("111111");
  await expect(page.getByText(/That code doesn’t work/)).toBeVisible();
  await field.fill("724186");
  await expect(page).toHaveURL(/\/staff$/);
  // The first time on a device, how it works comes first
  await expect(page.getByRole("dialog", { name: "How it works" })).toBeVisible();
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.getByRole("heading", { name: /Preparing/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: /Preparing/ })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("scanning it needs no typing, only Next, and the code leaves the address", async ({
  page,
}) => {
  await page.goto(`/tablet#724186.${"s".repeat(16)}`);
  await expect(page).toHaveURL(/\/tablet$/);
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page).toHaveURL(/\/staff$/);
});

for (const [name, width, height] of [
  ["small phone", 320, 640],
  ["phone with its keyboard up", 393, 431],
  ["tablet", 1180, 740],
  ["upright tablet", 768, 1024],
] as const) {
  test(`the code screen fits a ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/tablet");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });
}
