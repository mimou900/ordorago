// Our admin page (decision 65, docs/design/admin.html) and the owner's correction page.
import { expect, test, type Page } from "@playwright/test";

async function as(page: Page, cookies: Record<string, string>) {
  await page.context().addCookies(
    Object.entries({
      "e2e-owner": "approved",
      "e2e-shop": "kebab",
      NEXT_LOCALE: "en",
      ...cookies,
    }).map(([name, value]) => ({ name, value, domain: "127.0.0.1", path: "/" })),
  );
}
const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

for (const [what, width, height] of [
  ["phone", 393, 780],
  ["tablet", 820, 1180],
  ["computer", 1280, 800],
] as const) {
  test(`check, undo, find and pause on a ${what}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await as(page, { "e2e-admin": "1" });
    const sent: string[] = [];
    await page.route("**/v1/admin/organizations/**", async (route) => {
      if (route.request().method() === "GET") {
        const paid = { cents: 45600, refundedCents: 0, currency: "eur" };
        const payments = [{ ...paid, id: "ch_1", paidAt: "2026-12-20T10:00:00Z" }];
        return route.fulfill({ status: 200, json: { payments } });
      }
      sent.push(route.request().url().split("/organizations/")[1] ?? "");
      await route.fulfill({ status: 200, json: {} });
    });
    const shot = async (name: string) => {
      expect(await sideways(page), name).toBeLessThanOrEqual(0);
      await page.screenshot({ path: info.outputPath(`${name}.png`) });
    };
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "3 to check" })).toBeVisible();
    await shot("home");

    await page.getByRole("link", { name: /Mori Sushi/ }).click();
    await expect(page.getByText("A map link, not a website")).toBeVisible();
    await shot("one");
    await page.getByRole("button", { name: "Ask for a fix" }).click();
    // What looks odd is already chosen
    await expect(page.getByRole("button", { name: "Website or map link" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.getByRole("button", { name: "Back" }).click();
    await page.getByRole("button", { name: "Approve" }).click();
    await expect(page.getByRole("heading", { name: "2 to check" })).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("heading", { name: "3 to check" })).toBeVisible();
    expect(sent).toEqual([]);

    await page.getByRole("link", { name: "Restaurants" }).click();
    await page.getByRole("searchbox").fill("uzupis");
    await expect(page.locator(".admin-list li")).toHaveCount(1);
    await page.getByRole("searchbox").fill("");
    await shot("all");
    await page.getByRole("link", { name: /Noodle Box/ }).click();
    await page.getByRole("button", { name: "Pause this restaurant" }).click();
    await expect(page.getByText("Noodle Box is paused")).toBeVisible();
    await shot("paused");
    await page.getByRole("button", { name: "Refund" }).click();
    await expect(page.getByText("Give €456.00 back to Noodle Box?")).toBeVisible();
    await shot("refund");
    await page.getByRole("button", { name: "Back" }).click();
    await page.getByRole("button", { name: "Delete this restaurant" }).click();
    await expect(page.getByRole("button", { name: "Delete for good" })).toBeDisabled();
    await shot("delete");
    await page.getByRole("button", { name: "Back" }).click();
    // The page's back button works, and a new decision sends the one before
    await page.goBack();
    await expect(page.getByRole("heading", { name: "Restaurants" })).toBeVisible();
    await page.goto("/admin#check/a1");
    await page.getByRole("button", { name: "Refuse" }).click();
    await expect.poll(() => sent).toEqual(["b3/pause"]);
    await expect.poll(() => sent, { timeout: 12_000 }).toEqual(["b3/pause", "a1/decide"]);
    await page.getByRole("link", { name: "Health" }).click();
    await expect(page.getByText("Answers in 4 ms")).toBeVisible();
    await shot("health");
  });
}

test("for anyone else the page does not exist", async ({ page }) => {
  await as(page, {});
  expect((await page.goto("/admin"))?.status()).toBe(404);
});

test("the owner corrects only what we asked, with the right keyboard", async ({ page }, info) => {
  await page.setViewportSize({ width: 393, height: 780 });
  await as(page, { "e2e-fix": "1" });
  await page.goto("/owner");
  await expect(page).toHaveURL(/\/owner\/fix$/);
  // The address box suggests addresses, which makes it a combobox
  await expect(page.getByRole("textbox").or(page.getByRole("combobox"))).toHaveCount(2);
  await expect(page.getByLabel("Phone", { exact: true })).toHaveAttribute("inputmode", "tel");
  await page.getByRole("button", { name: "Send again" }).click();
  await expect(page.getByLabel("Address", { exact: true })).toBeFocused();
  await page.screenshot({ path: info.outputPath("fix.png") });
  await page.getByLabel("Address", { exact: true }).fill("Pilies g. 3, Vilnius");
  await page.getByLabel("Phone", { exact: true }).fill("+370 600 11111");
  // With the keyboard up the button can still be reached
  await page.setViewportSize({ width: 393, height: 431 });
  await page.getByRole("button", { name: "Send again" }).scrollIntoViewIfNeeded();
  await expect(page.getByRole("button", { name: "Send again" })).toBeInViewport({ ratio: 1 });
  const post = page.waitForRequest((r) => r.url().endsWith("/fix") && r.method() === "POST");
  await page.getByRole("button", { name: "Send again" }).click();
  expect((await post).postDataJSON()).toEqual({
    address: "Pilies g. 3, Vilnius",
    phone: "+37060011111",
  });
});

test("the email's View button: straight to the restaurant, by way of signing in", async ({
  page,
}) => {
  const id = "00000000-0000-4000-8000-000000000000";
  await page.goto(`/admin?check=${id}`);
  await expect(page).toHaveURL(new RegExp(`/sign-in\\?admin=${id}$`));
  // Anything but a restaurant's id is dropped
  await page.goto("/admin?check=//evil.example");
  await expect(page).toHaveURL(/\/sign-in\?admin$/);
  await as(page, { "e2e-admin": "1" });
  await page.goto(`/admin?check=${id}`);
  await expect(page).toHaveURL(new RegExp(`/admin#check/${id}$`));
});
