import { expect, test, type Page } from "@playwright/test";
import { plainLogo } from "@ordorago/shared/logo";

// The restaurant's own logo (decision 73): what a real browser draws must be what the server takes
const url = "http://127.0.0.1:3199";
// The owner has two restaurants: the link says which one
const PAGE = "/owner/logo?restaurant=o0000000-0000-4000-8000-0000000000e2";
const svg = (inside: string) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300">${inside}<circle cx="200" cy="150" r="90"/><rect x="60" y="230" width="280" height="40"/></svg>`,
  );
const LOGOS = {
  dark: svg(`<g fill="#b3261e"/>`),
  pale: svg(`<style>*{fill:#fff}</style>`),
  own: svg(`<style>circle,rect{fill:#ffd400}</style><path fill="#0a5c36" d="M0 0h400v300H0z"/>`),
};

async function owner(page: Page) {
  await page.context().addCookies(
    Object.entries({
      "e2e-owner": "approved",
      "e2e-shop": "pizza",
      "e2e-plan": "trial",
      "e2e-billing": "saved",
      "e2e-logo": "1",
    }).map(([name, value]) => ({ name, value, url })),
  );
}
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const [name, buffer] of Object.entries(LOGOS)) {
  test(`${name}: picked, sized, saved`, async ({ page }, info) => {
    await page.setViewportSize({ width: 393, height: 760 });
    await owner(page);
    await page.goto(PAGE);
    await page
      .locator("input[type=file]")
      .setInputFiles({ name: "logo.svg", mimeType: "image/svg+xml", buffer });
    await page.getByRole("slider", { name: "Size" }).fill("0.9");
    await page.screenshot({ path: info.outputPath(`logo-${name}.png`) });
    const [sent] = await Promise.all([
      page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/logo")),
      page.getByRole("button", { name: "Use this logo" }).click(),
    ]);
    const { png } = sent.postDataJSON() as { png: string };
    expect(plainLogo(Buffer.from(png, "base64"))).not.toBeNull();
    await expect(page.getByRole("heading", { name: "Your customers see it now" })).toBeVisible();
  });
}

for (const locale of ["en", "fr", "lt"]) {
  test.describe(locale, () => {
    test.use({ locale });
    test("fits a small phone and a computer", async ({ page }, info) => {
      await owner(page);
      for (const [width, height] of [
        [320, 560],
        [393, 431],
        [1280, 800],
      ] as const) {
        await page.setViewportSize({ width, height });
        await page.goto(PAGE);
        await expect(page.locator(".shop-go")).toBeVisible();
        expect(await fits(page)).toBe(true);
        await page.screenshot({ path: info.outputPath(`page-${locale}-${width}.png`) });
      }
      await page.goto("/owner/plans");
      await expect(page.locator('a[href^="/owner/logo?restaurant="]')).toBeVisible();
    });
  });
}
