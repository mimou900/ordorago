// ordorago.com's home page on a phone: nothing scrolls sideways, the hero phone plays, and
// the demo runs end to end by touch. SITE_SHOTS=<folder> also saves full-page screenshots.
import { expect, test } from "@playwright/test";

test("the home page fits a phone and its demo runs by touch", async ({ page }, info) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  // Nothing wider than the screen
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);

  // The hero phone moves on by itself
  const caption = page.getByText("They scan the QR at your counter");
  await expect(caption).toBeVisible();
  await expect(page.getByText("Type the receipt number")).toBeVisible({ timeout: 6000 });

  const shots = process.env.SITE_SHOTS;
  // The bottom bar waits until the hero's buttons have scrolled away
  await expect(page.locator("[inert]").filter({ hasText: "15 minutes" })).toHaveAttribute(
    "aria-hidden",
    "true",
  );
  if (shots) {
    await page.screenshot({ path: `${shots}/${info.project.name.split(" ")[0]}-top.png` });
    await page.screenshot({
      path: `${shots}/${info.project.name.split(" ")[0]}-full.png`,
      fullPage: true,
    });
  }

  // The demo: READY, the 3-second hold, the lock screen rings, "I'm coming", Collected
  const demo = page.locator("#demo");
  await demo.scrollIntoViewIfNeeded();
  await demo.getByRole("button", { name: "READY", exact: true }).first().click();
  await expect(demo.getByRole("button", { name: "Undo" })).toBeVisible();
  const alert = demo.getByRole("alert");
  await expect(alert).toContainText("Your order is ready!", { timeout: 6000 });
  if (shots)
    await alert.screenshot({ path: `${shots}/${info.project.name.split(" ")[0]}-ready.png` });
  await alert.getByRole("button", { name: "I'm coming" }).click();
  await expect(demo.getByText("On the way", { exact: true }).first()).toBeVisible();
  await demo.getByRole("button", { name: "Collected" }).click();
  await expect(demo.getByText("Collected. Enjoy your meal!")).toBeVisible();
});
