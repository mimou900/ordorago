// What the owner prints (decision 63): one stand, the same stand twice, or numbered tickets.
import { expect, test, type Locator, type Page } from "@playwright/test";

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

/** Their paper is on the screen: from here the page answers. */
const drawn = (page: Page) =>
  expect
    .poll(() => page.locator("canvas.poster").evaluate((c) => (c as HTMLCanvasElement).height))
    .toBe(1100);

const choose = async (page: Page, group: "design" | "size", nth: number) => {
  await page.locator(`.print-${group}s label`).nth(nth).click();
  await expect(page.locator(`.print-page input[name=${group}]`).nth(nth)).toBeChecked();
};

test("four designs, five sizes: the preview follows, nothing sticks out", async ({
  page,
}, info) => {
  await open(page);
  await drawn(page);
  const paper = page.getByRole("img", { name: /QR code for/ });
  const seen = new Set<string>();
  for (const nth of [0, 1, 2, 3]) {
    await choose(page, "design", nth);
    await page.waitForTimeout(250);
    seen.add(await paper.evaluate((c) => (c as HTMLCanvasElement).toDataURL()));
  }
  expect(seen.size).toBe(4);
  await choose(page, "size", 4);
  await expect
    .poll(() =>
      paper.evaluate((c) => (c as HTMLCanvasElement).width / (c as HTMLCanvasElement).height),
    )
    .toBe(1);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  await page.screenshot({ path: info.outputPath("studio.png"), fullPage: true });
});

test("a location from before can switch to scan first, next to its code", async ({ page }) => {
  await open(page);
  await drawn(page);
  const kept = page.waitForRequest((r) => r.method() === "PATCH");
  await page.locator("summary", { hasText: "How customers get their number" }).click();
  await page.getByRole("radio", { name: /They scan first/ }).check();
  expect((await kept).postDataJSON()).toEqual({ settings: { counter: "first" } });
});

test("a phone without Arial still gets its paper", async ({ page }) => {
  await page.addInitScript(() => {
    document.fonts.load = () => Promise.reject(new DOMException("no such font", "NetworkError"));
  });
  await open(page);
  await drawn(page);
});

test("takes the file: a picture, a PDF, and one for a print shop", async ({ page }) => {
  await open(page);
  await drawn(page);
  const files = page.locator(".print-files button");
  const taken = page.waitForRequest(/\/stand-printed$/);
  const take = async (button: Locator) => {
    const [file] = await Promise.all([page.waitForEvent("download"), button.click()]);
    const chunks: Buffer[] = [];
    for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer);
    return { name: file.suggestedFilename(), bytes: Buffer.concat(chunks) };
  };
  // The main button downloads; taking the file is what ticks the setup step (decision 79)
  const pdf = await take(page.getByRole("button", { name: "Download", exact: true }));
  expect(pdf.name).toBe("ordorago-qr-a6-colour.pdf");
  expect(pdf.bytes.subarray(0, 5).toString()).toBe("%PDF-");
  await taken;
  const shop = await take(files.nth(0));
  expect(shop.name).toBe("ordorago-qr-a6-colour-print-shop.pdf");
  expect(shop.bytes.toString("latin1")).toContain("/TrimBox [8.504 8.504 ");
  const png = await take(files.nth(1));
  expect(png.name).toBe("ordorago-qr-a6-colour.png");
  // 105 mm at 300 dots to the inch
  expect(png.bytes.readUInt32BE(16)).toBe(1240);
});

test("prints: four small ones to an A4 sheet, one page and nothing else", async ({
  page,
}, info) => {
  test.skip(!info.project.name.startsWith("chromium"), "only Chromium can write a PDF");
  await page.addInitScript(() => {
    window.print = () => document.documentElement.setAttribute("data-printed", "");
  });
  await open(page, "two");
  await drawn(page);
  await page.getByRole("button", { name: /^Print now/ }).click();
  await expect(page.locator("html[data-printed]")).toHaveCount(1);
  await expect(page.locator(".sheet img")).toHaveCount(4);
  await page.pdf({ path: info.outputPath("sheet.pdf"), preferCSSPageSize: true });
  expect(await papers(page)).toBe(1);
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(page.locator(".sheet")).toHaveCount(0);
});
