// Light and dark mode (docs/design/light-mode.html): every screen follows the device's own
// setting, and READY looks the same in both.
import { expect, test, type Page } from "@playwright/test";

const PEARL = "rgb(246, 244, 238)";
const INK = "rgb(20, 22, 31)";
const LIME = "rgb(200, 240, 49)";

const pageColours = (page: Page) =>
  page.evaluate(() => {
    const s = getComputedStyle(document.documentElement);
    return { background: s.backgroundColor, text: s.color, scheme: s.colorScheme };
  });

const light = { background: PEARL, text: INK, scheme: "light" };
const dark = { background: INK, text: PEARL, scheme: "dark" };

for (const [scheme, expected] of [
  ["light", light],
  ["dark", dark],
] as const) {
  test.describe(`${scheme} device`, () => {
    test.use({ colorScheme: scheme });

    test("the customer page, sign-in, staff and owner pages follow it", async ({ page }) => {
      await page
        .context()
        .addCookies([{ name: "e2e-owner", value: "approved", domain: "127.0.0.1", path: "/" }]);
      for (const path of ["/r/e2etest1", "/sign-in", "/staff/setup", "/owner"]) {
        await page.goto(path);
        expect(await pageColours(page), path).toEqual(expected);
      }
    });

    test("the counter screen's ready numbers are lime", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.addInitScript(
        (key) => localStorage.setItem("ordorago:device-key", key),
        "c".repeat(43),
      );
      await page.goto("/staff/counter");
      await expect(page.getByRole("heading", { name: "Ready for collection" })).toBeVisible();
      expect(await pageColours(page)).toEqual(expected);
      const css = await page.evaluate(() => {
        const el = document.createElement("i");
        el.className = "counter-number bg-surface";
        document.body.append(el);
        const s = getComputedStyle(el);
        const seen = { background: s.backgroundColor, color: s.color };
        el.remove();
        return seen;
      });
      if (scheme === "light") expect(css).toEqual({ background: LIME, color: INK });
      else expect(css.color).toBe(LIME);
    });
  });
}
