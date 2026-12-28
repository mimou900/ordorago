// Signing up from anywhere in Europe (decision 77): the country is there already, addresses come
// up while they are typed, and a phone number is right however it is written.
import { expect, test, type Page } from "@playwright/test";

const signIn = async (page: Page, language = "en") => {
  await page
    .context()
    .addCookies(
      Object.entries({ "e2e-owner": "approved", "e2e-shop": "new", NEXT_LOCALE: language }).map(
        ([name, value]) => ({ name, value, url: "http://127.0.0.1:3199" }),
      ),
    );
  // As Vercel adds it, on our own page only
  await page.route("**/owner/setup", (route) =>
    route.continue({ headers: { ...route.request().headers(), "x-vercel-ip-country": "LT" } }),
  );
  await page.goto("/owner/setup");
};
const fitsWidth = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

for (const [size, viewport] of [
  ["phone", { width: 393, height: 780 }],
  ["small phone", { width: 320, height: 568 }],
  ["computer", { width: 1280, height: 800 }],
] as const) {
  test(`their name, country, address and phone on a ${size}`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
    await page.setViewportSize(viewport);
    await signIn(page);
    await page.getByLabel("Restaurant name").fill("Bella");

    // Where their connection is; another one is found by any of its names
    const country = page.getByRole("button", { name: /^Country/ });
    await expect(country).toContainText("Lithuania");
    await country.click();
    await shot("countries");
    const search = page.getByRole("searchbox");
    await search.fill("polska");
    await page.getByRole("button", { name: "Poland" }).click();
    await expect(country).toContainText("Poland");
    await country.click();
    await search.fill("LT");
    await search.press("Enter");
    await expect(country).toContainText("Lithuania");
    await expect(country).toBeFocused();

    await page.getByRole("button", { name: "Continue" }).click();

    // A street first, then its number, in the same town
    const address = page.getByLabel("Address", { exact: true });
    await address.pressSequentially("pilies");
    await expect(page.getByRole("option")).toContainText("Pilies g.");
    await shot("address");
    expect(await fitsWidth(page)).toBe(true);
    await page.getByRole("option").click();
    await expect(address).toBeFocused();
    await expect(address).toHaveValue("Pilies g. ");
    await address.pressSequentially("8");
    await expect(page.getByRole("option")).toContainText("Pilies g. 8");
    await address.press("ArrowDown");
    await address.press("Enter");
    await expect(address).toHaveValue("Pilies g. 8, 01403 Vilnius");
    await shot("picked");
    // Closing the list moves nothing: a tap elsewhere is never lost
    const go = page.getByRole("button", { name: "Create my account" });

    await address.fill("pilies");
    await expect(page.getByRole("option")).toBeVisible();
    expect(await go.evaluate((e) => (e as HTMLElement).offsetTop)).toBe(
      await go.evaluate((e) => {
        (document.activeElement as HTMLElement).blur();
        return (e as HTMLElement).offsetTop;
      }),
    );

    // France: the address picked in Vilnius goes, and only French ones come up
    const moveTo = async (where: string) => {
      await page.getByRole("button", { name: "Restaurant name" }).click();
      await country.click();
      await search.fill(where);
      await search.press("Enter");
      await page.getByRole("button", { name: "Continue" }).click();
    };
    await address.fill("pilies 8");
    await page.getByRole("option").click();
    await moveTo("france");
    await expect(address).toHaveValue("");
    const asked = page.waitForRequest((r) => r.url().includes("/photon/"));
    await address.pressSequentially("pilies 8");
    expect(new URL((await asked).url()).searchParams.get("countrycode")).toBe("FR");
    await page.waitForTimeout(600);
    await expect(page.getByRole("option")).toHaveCount(0);
    await address.fill("rivoli 8");
    await expect(page.getByRole("option")).toContainText("75004 Paris");
    await moveTo("LT");
    await address.fill("Pilies g. 8, 01403 Vilnius");

    const link = page.getByLabel("Website, Google Maps or Instagram link");
    await link.fill("bella.lt");
    const phone = page.getByLabel("Phone", { exact: true });
    await phone.fill("612 34");
    await link.focus();
    await expect(page.getByText("This number is too short for +370.")).toBeVisible();
    await shot("too-short");
    expect(await fitsWidth(page)).toBe(true);
    await page.getByRole("button", { name: /^Country code: Lithuania/ }).click();
    await shot("codes");
    await page.getByRole("button", { name: "Close" }).click();
    await phone.fill("8 (612) 345-67");
    await expect(page.getByText("This number is too short for +370.")).toHaveCount(0);
    const post = page.waitForRequest(
      (r) => r.url().endsWith("/v1/organizations") && r.method() === "POST",
    );
    await go.click();
    expect((await post).postDataJSON()).toMatchObject({
      name: "Bella",
      country: "LT",
      address: "Pilies g. 8, 01403 Vilnius",
      phone: "+37061234567",
      branch: { name: "Bella", timezone: "Europe/Vilnius", defaultLocale: "lt" },
    });
    expect(errors).toEqual([]);
  });
}
