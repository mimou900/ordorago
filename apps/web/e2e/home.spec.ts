// ordorago.com's home page on a phone: nothing scrolls sideways, the hero phone plays, and
// the demo runs end to end by touch. SITE_SHOTS=<folder> also saves screenshots.
import { expect, test } from "@playwright/test";

test("the home page fits a phone and its demo runs by touch", async ({ page }, info) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  // Nothing wider than the screen
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);

  // The film loads, plays by itself in the page's language, and can be paused
  const film = page.locator("video");
  await expect(film).toHaveAttribute("src", "/site/film/en.mp4");
  await expect
    .poll(() => film.evaluate((el: HTMLVideoElement) => el.currentTime), { timeout: 15_000 })
    .toBeGreaterThan(0.5);
  await page.getByRole("button", { name: "Pause the film" }).click();
  expect(await film.evaluate((el: HTMLVideoElement) => el.paused)).toBe(true);

  // Scrolling plays one order: the pinned phone ends on the customer's way to the counter
  const journey = page.locator("#how [data-pinned]");
  const scrollThrough = (part: number) =>
    journey.evaluate((el, p) => {
      const top = el.getBoundingClientRect().top + window.scrollY;
      window.scrollTo(0, top + (el.clientHeight - window.innerHeight) * p);
    }, part);
  const step = (name: string) => page.locator("#how li").filter({ hasText: name });
  await scrollThrough(0.1);
  await expect(step("They scan and type their number")).toHaveCSS("opacity", "1");
  await scrollThrough(0.6);
  await expect(step("You tap READY")).toHaveCSS("opacity", "1");
  await expect(step("They scan and type their number")).toHaveCSS("opacity", "0");
  await scrollThrough(0.95);
  await expect(step("They tap")).toHaveCSS("opacity", "1");
  await page.evaluate(() => window.scrollTo(0, 0));

  const shots = process.env.SITE_SHOTS;
  // The bottom bar waits until the hero's buttons have scrolled away
  await expect(
    page.locator("[inert]").filter({ hasText: "30 days of Pro free. No card." }),
  ).toHaveAttribute("aria-hidden", "true");
  if (shots) {
    await page.screenshot({ path: `${shots}/${info.project.name.split(" ")[0]}-top.png` });
    // The page is too tall for one full-page shot (the screens row scrolls sideways)
    for (const part of ["#demo", "#pricing", "footer"]) {
      await page.locator(part).screenshot({
        path: `${shots}/${info.project.name.split(" ")[0]}-${part.replace("#", "")}.png`,
      });
    }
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

test("changing the language changes the words and the screens", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("banner")
    .getByRole("button", { name: /English/ })
    .click();
  await page.getByRole("banner").getByRole("button", { name: "Lietuvių" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Jų telefonas yra pultelis.");
  await expect(page.locator('#how img[src^="/site/screens/lt/"]')).toHaveCount(4);
  await expect(page.locator('#how img:not([src^="/site/screens/lt/"])')).toHaveCount(0);
});

test("the menu leads to a section", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Menu" }).click();
  await page.locator("#site-menu").getByRole("link", { name: "Pricing" }).click();
  await expect(page.locator("#site-menu")).toBeHidden();
  await expect(page.getByRole("heading", { name: "Less than a coffee a day." })).toBeInViewport();
});

test("Start free opens the restaurant's sign-up, with the founding offer", async ({ page }) => {
  await page.goto("/");
  await page.locator("#hero-cta").getByRole("link", { name: "Start free" }).click();
  await expect(page).toHaveURL(/\/sign-in\?start/);
  await expect(
    page.getByRole("heading", { name: "Create your restaurant's account" }),
  ).toBeVisible();
  await expect(page.getByText(/Your first 30 days of Pro are free/)).toBeVisible();
});

for (const path of ["/support", "/privacy", "/terms", "/legal", "/sign-in?start"]) {
  test(`${path} fits a phone`, async ({ page }, info) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    const shots = process.env.SITE_SHOTS;
    if (shots && info.project.name.startsWith("webkit"))
      await page.screenshot({ path: `${shots}/page${path.replace(/[/?]/g, "-")}.png` });
  });
}
