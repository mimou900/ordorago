// What the owner prints (decision 63): one stand, the same stand twice, or numbered tickets.
import { expect, test, type Page } from "@playwright/test";

const STAND = "/owner/locations/b0000000-0000-4000-8000-0000000000e2/stand";

async function open(page: Page, counter?: "two" | "tickets") {
  const url = "http://127.0.0.1:3199";
  await page
    .context()
    .addCookies([
      { name: "e2e-owner", value: "approved", url },
      ...(counter ? [{ name: "e2e-counter", value: counter, url }] : []),
    ]);
  await page.goto(STAND);
}
/** Paper pages in the printed document. */
const papers = async (page: Page) =>
  (await page.pdf({ preferCSSPageSize: true })).toString("latin1").match(/\/Type\s*\/Page\b/g)
    ?.length;

test("numbered tickets: each opens its own number, twelve to a sheet", async ({ page }, info) => {
  await open(page, "tickets");
  const tickets = page.locator(".tickets li");
  await expect(tickets).toHaveCount(60);
  await expect(tickets.first().locator("img")).toHaveAttribute("src", /\?n=001&/);
  await tickets.first().locator("img").scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      tickets
        .locator("img")
        .evaluateAll((all) => all.every((i) => (i as HTMLImageElement).naturalWidth > 0)),
    )
    .toBe(true);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  await page.screenshot({ path: info.outputPath("tickets.png") });
  if (info.project.name.startsWith("chromium")) {
    await page.emulateMedia({ media: "print" });
    await page.pdf({ path: info.outputPath("tickets.pdf"), preferCSSPageSize: true });
    expect(await papers(page)).toBe(5);
    await page.emulateMedia({ media: null });
  }
  await page.getByRole("link", { name: "Next 60" }).click();
  await expect(tickets.first().locator("b")).toHaveText("061");
});

test("two codes: the same stand on two cards; one code stays one", async ({ page }, info) => {
  test.skip(!info.project.name.startsWith("chromium"), "only Chromium can write a PDF");
  await open(page, "two");
  await expect(page.locator(".stand")).toHaveCount(2);
  expect(await papers(page)).toBe(2);
  await page.context().clearCookies({ name: "e2e-counter" });
  await page.reload();
  await expect(page.locator(".stand")).toHaveCount(1);
  expect(await papers(page)).toBe(1);
});
