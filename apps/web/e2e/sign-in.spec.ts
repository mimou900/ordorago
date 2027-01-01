// The login on real phone sizes: the open keyboard must not change the design, and the language
// menu fits, marks the language and keeps what was typed. A browser here can only pretend a
// keyboard: "the page gets shorter" is what some Android browsers do; iPhones keep the page.
import { expect, test, type Page } from "@playwright/test";

const PHONES = [
  [320, 568],
  [360, 640],
  [375, 667],
  [393, 852],
  [430, 932],
] as const;

const places = (page: Page) =>
  page.evaluate(() =>
    [".night > img", ".night-top", ".night h1", ".night form", ".night-go"].map((s) => {
      const box = document.querySelector(s)?.getBoundingClientRect();
      return [s, box?.width, box?.height, (box?.top ?? 0) + window.scrollY].join(" ");
    }),
  );
const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const setLanguage = (page: Page, value: string) =>
  page.context().addCookies([{ name: "NEXT_LOCALE", value, domain: "127.0.0.1", path: "/" }]);

for (const lang of ["en", "fr", "lt"]) {
  test(`the keyboard changes nothing on the login, in ${lang}`, async ({ page, browserName }) => {
    test.skip(browserName === "firefox", "needs a touch screen, which this Firefox has not");
    await setLanguage(page, lang);
    await page.route("**/v1/auth/sign-in/send-code", (route) =>
      route.fulfill({
        json: { status: true },
        headers: {
          "access-control-allow-origin": new URL(page.url()).origin,
          "access-control-allow-credentials": "true",
          "access-control-allow-headers": "content-type, accept-language",
        },
      }),
    );
    for (const [width, height] of PHONES) {
      await page.setViewportSize({ width, height });
      await page.goto("/sign-in?start");
      // Nobody types before the page has started: from then on it knows its full height
      await expect(page.locator("html")).toHaveAttribute("style", /--tallest/);
      const check = async (field: string) => {
        await page.locator(field).focus();
        await page.evaluate(() => window.scrollTo(0, 0));
        const before = await places(page);
        // About 45 % of a phone is keyboard
        await page.setViewportSize({ width, height: Math.round(height * 0.55) });
        expect(await places(page), `${width}x${height} ${field}`).toEqual(before);
        await page.locator(field).scrollIntoViewIfNeeded();
        await expect(page.locator(field)).toBeInViewport({ ratio: 1 });
        // WebKit may still move the page for the focused field after one scroll: try again
        await expect(async () => {
          await page.locator(".night-go").scrollIntoViewIfNeeded();
          await expect(page.locator(".night-go")).toBeInViewport({ ratio: 1, timeout: 1_000 });
        }).toPass({ timeout: 15_000 });
        await page.setViewportSize({ width, height });
        expect(await places(page)).toEqual(before);
        expect(await sideways(page)).toBeLessThanOrEqual(0);
        // Under 16 px an iPhone zooms in
        expect(
          await page.locator(field).evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
        ).toBeGreaterThanOrEqual(16);
      };
      await check("input[name=email]");
      await page.locator("input[name=email]").fill("anna@kebabine.lt");
      await page.locator(".night-go").click();
      await expect(page.locator(".digits")).toBeVisible();
      await check("input[name=code]");
    }
  });
}

test("opened with the keyboard already up, the page has its usual shape", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 431 });
  await page.goto("/sign-in?start");
  const [title, photo] = await Promise.all([
    page.locator(".night h1").boundingBox(),
    page.locator(".night > img").boundingBox(),
  ]);
  expect(photo?.height ?? 0).toBeGreaterThan(340);
  expect(title?.y ?? 0).toBeGreaterThan(160);
});

test("the language menu: one arrow with room around it, and the typed email stays", async ({
  page,
}) => {
  await setLanguage(page, "en");
  for (const width of [320, 393, 1180]) {
    await page.setViewportSize({ width, height: 740 });
    await page.goto("/sign-in?start");
    const button = page.getByRole("button", { name: "Language: English" });
    const [box, word, arrow] = await Promise.all([
      button.boundingBox(),
      button.locator("span").boundingBox(),
      button.locator("svg").last().boundingBox(),
    ]);
    if (!box || !word || !arrow) throw new Error("the language button is not drawn");
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(arrow.x - (word.x + word.width)).toBeGreaterThanOrEqual(8);
    expect(box.x + box.width - (arrow.x + arrow.width)).toBeGreaterThanOrEqual(14);
    expect(Math.abs(arrow.y + arrow.height / 2 - (box.y + box.height / 2))).toBeLessThan(1.5);
    await button.click();
    const menu = page.locator(".language-menu");
    await expect(menu.getByRole("button")).toHaveCount(3);
    await expect(menu.locator("[aria-current=true]")).toContainText("English");
    for (const choice of await menu.getByRole("button").all())
      await expect(choice).toBeInViewport({ ratio: 1 });
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await page.keyboard.press("Escape");
  }
  await page.getByLabel("Your email").fill("anna@kebabine.lt");
  await page.getByRole("button", { name: "Language: English" }).click();
  await page
    .locator(".language-menu")
    .getByRole("button", { name: /Lietuvių/ })
    .click();
  await expect(page.locator("html")).toHaveAttribute("lang", "lt");
  await expect(page.locator("input[name=email]")).toHaveValue("anna@kebabine.lt");
});
