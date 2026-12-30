// The order QR screen (decision 56, docs/design/order-qr-screen.html) in Chromium, WebKit and
// Firefox against the fake API: the code fits every tablet, one scan opens the order, and
// staff put a number on the screen. The whole journey runs in e2e-stack/flow.spec.ts.
import { expect, test, type Page } from "@playwright/test";
import { qrSvg } from "../src/lib/qr";

const as = (page: Page, letter: string) =>
  page.addInitScript((key) => {
    localStorage.setItem("ordorago:device-key", key);
    localStorage.setItem("ordorago:staff-practice", "1");
  }, letter.repeat(43));
const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

for (const [what, width, height] of [
  ["a 10-inch tablet", 1180, 820],
  ["a tablet standing upright", 820, 1180],
  ["a small tablet", 960, 600],
  ["a phone used as a screen", 390, 844],
  ["a phone lying down", 844, 390],
] as const) {
  test(`the code and its number fit ${what}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await as(page, "o");
    await page.goto("/staff/order-qr");
    const code = page.getByRole("img", { name: "QR code for order 034" });
    await expect(code).toBeVisible();
    await expect(page.getByRole("heading", { name: "034" })).toBeInViewport({ ratio: 1 });
    await expect(code).toBeInViewport({ ratio: 1 });
    await expect(page.getByText("Scan it. We'll tell you when it's ready.")).toBeInViewport({
      ratio: 1,
    });
    const box = await code.boundingBox();
    expect(Math.abs((box?.width ?? 0) - (box?.height ?? 1))).toBeLessThan(1);
    expect(box?.width ?? 0).toBeGreaterThan(160);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    const link = new URL("/r/e2ecdunt?s=e2eticket234", page.url()).toString();
    expect(await code.getAttribute("src")).toBe(
      `data:image/svg+xml,${encodeURIComponent(qrSvg(link))}`,
    );
    await info.attach("screen", { body: await page.screenshot(), contentType: "image/png" });
  });
}

test("a scan opens the order with nothing to type, and a reload keeps it", async ({ page }) => {
  await page.goto("/r/e2etest1?s=e2eticket234");
  await expect(page.locator(".big")).toContainText("034");
  await expect(page.getByLabel("Order number")).toHaveCount(0);
  await expect(page).toHaveURL(/\/r\/e2etest1$/);
  await page.reload();
  await expect(page.locator(".big")).toContainText("034");
});

test("an old code asks for the number, in words", async ({ page }) => {
  await page.goto("/r/e2etest1?s=222222222222");
  await expect(
    page.getByText("This code is too old. Enter the number on your receipt."),
  ).toBeVisible();
  await page.getByLabel("Order number").fill("35");
  await page.getByRole("button", { name: "Track my order" }).click();
  await expect(page.locator(".big")).toContainText("035");
});

for (const [what, width, height] of [
  ["the shared tablet", 1180, 820],
  ["a staff phone", 390, 844],
] as const) {
  test(`staff show and hide a code on ${what}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await as(page, "s");
    await page.goto("/staff");
    await page.getByRole("button", { name: "Other number" }).click();
    const pad = page.getByRole("dialog", { name: "Other number" });
    for (let i = 0; i < 3; i += 1)
      await pad.getByRole("button", { name: "7", exact: true }).click();
    await pad.getByRole("button", { name: "Show QR code" }).click();
    const strip = page.getByRole("region", { name: /On the customer’s screen/ });
    await expect(strip.getByText("777")).toBeVisible();
    const hide = strip.getByRole("button", { name: "Hide" });
    expect((await hide.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(64);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await info.attach("staff", { body: await page.screenshot(), contentType: "image/png" });
    await hide.click();
    await expect(strip).toHaveCount(0);
  });
}
