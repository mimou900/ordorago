// The owner pages on phones (decision 50): every page fits a 360 px wide screen without
// sideways scrolling, with long restaurant and location names. Runs in Chromium, WebKit and
// Firefox as phones, against the fake API (a cookie `e2e-owner=<review status>` signs in).
import { expect, test, type Page } from "@playwright/test";

const BRANCH = "b0000000-0000-4000-8000-0000000000e2";

async function signInAs(
  page: Page,
  status: "pending" | "approved" | "rejected",
  /** What a live restaurant cooks, or "new" for an owner without a restaurant yet. */
  shop?: string,
) {
  const cookie = { domain: "127.0.0.1", path: "/" };
  await page
    .context()
    .addCookies([
      { name: "e2e-owner", value: status, ...cookie },
      ...(shop ? [{ name: "e2e-shop", value: shop, ...cookie }] : []),
    ]);
}

/** True when nothing on the page is wider than the screen. */
const fitsWidth = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const width of [360, 390]) {
  test.describe(`${width} px wide`, () => {
    test.use({ viewport: { width, height: 780 } });

    test("while we check: what happens next, a film, and nothing to open", async ({
      page,
    }, info) => {
      await signInAs(page, "pending");
      await page.goto("/owner");
      await expect(
        page.getByRole("heading", { level: 1, name: "We're checking your restaurant" }),
      ).toBeVisible();
      await expect(page.locator("video")).toBeVisible();
      await expect(page.getByRole("link", { name: "My QR code" })).toHaveCount(0);
      expect(await fitsWidth(page)).toBe(true);
      await page.screenshot({ path: info.outputPath("waiting.png"), fullPage: true });
      // Nor by its address
      for (const path of [
        `/owner/locations/${BRANCH}`,
        `/owner/locations/${BRANCH}/stand`,
        `/owner/pins/${BRANCH}`,
        "/owner/tablet",
        "/owner/test",
        "/owner/plans",
        "/owner/plan",
        "/owner/look",
        "/owner/logo",
        "/owner/setup",
        "/owner/setup/location",
      ]) {
        await page.goto(path);
        await expect(page, path).toHaveURL(/\/owner$/);
      }
    });

    test("a mistake in what they sent can be put right", async ({ page }, info) => {
      await signInAs(page, "pending");
      await page.goto("/owner");
      await page.getByRole("link", { name: /Pilies g\. 8/ }).click();
      await expect(page.getByLabel("Address", { exact: true })).toHaveValue(
        "Pilies g. 8, 01403 Vilnius",
      );
      expect(await fitsWidth(page)).toBe(true);
      await page.screenshot({ path: info.outputPath("sent.png"), fullPage: true });
      await page.getByRole("button", { name: "Save" }).click();
      await expect(page).toHaveURL(/\/owner$/);
    });

    test("once approved: three things to do, with everything else open", async ({ page }, info) => {
      await signInAs(page, "approved");
      await page.goto("/owner");
      await expect(
        page.getByRole("heading", { level: 1, name: /^Welcome, Kepykla/ }),
      ).toBeVisible();
      await expect(page.getByText("0 of 3 done")).toBeVisible();
      await expect(page.getByRole("link", { name: "My QR code" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Choose your look" })).toBeVisible();
      expect(await fitsWidth(page)).toBe(true);
      await page.screenshot({ path: info.outputPath("first-steps.png"), fullPage: true });
    });

    test("what is done leaves the list, and the screen asks about their receipts", async ({
      page,
    }, info) => {
      await signInAs(page, "approved");
      await page
        .context()
        .addCookies([{ name: "e2e-printed", value: "1", domain: "127.0.0.1", path: "/" }]);
      await page.goto("/owner");
      await expect(page.getByText("1 of 3 done")).toBeVisible();
      await expect(page.getByRole("link", { name: /Download your QR code/ })).toHaveCount(0);
      await page.getByRole("link", { name: /Connect your staff screen/ }).click();
      await expect(page).toHaveURL(/\/owner\/tablet/);
      await expect(page.getByLabel("Number on your last receipt")).toBeVisible();
      expect(await fitsWidth(page)).toBe(true);
      await page.screenshot({ path: info.outputPath("receipt.png"), fullPage: true });
    });

    test("a restaurant we could not check", async ({ page }) => {
      await signInAs(page, "rejected");
      await page.goto("/owner");
      await expect(page.getByRole("link", { name: "Write to support@ordorago.com" })).toBeVisible();
      expect(await fitsWidth(page)).toBe(true);
    });

    for (const kind of ["kebab", "cafe", "other"]) {
      test(`the home of a restaurant that cooks: ${kind}`, async ({ page }) => {
        await signInAs(page, "approved", kind);
        await page.goto("/owner");
        await expect(page.getByRole("list", { name: "Open orders" })).toContainText("034Ready");
        // Lime means ready (rule 8), and the panel never covers the shop
        await expect(page.locator(".shop-ready")).toHaveCSS(
          "background-color",
          "rgb(200, 240, 49)",
        );
        const shop = await page.locator("svg.shop").boundingBox();
        const panel = await page.locator(".shop-panel").boundingBox();
        expect((shop?.y ?? 0) + (shop?.height ?? 0)).toBeLessThanOrEqual((panel?.y ?? 0) + 1);
        await expect(page.getByText("orders today")).toBeVisible();
        await expect(page.getByRole("link", { name: "My QR code" })).toBeVisible();
        expect(await fitsWidth(page)).toBe(true);
      });
    }

    test("changing the look opens the restaurant on screen, not another one", async ({ page }) => {
      await signInAs(page, "approved", "other");
      await page.goto("/owner");
      await page.getByRole("link", { name: "My restaurant" }).click();
      await page.getByRole("link", { name: "Change the look" }).click();
      // Theirs is chosen already
      await expect(
        page.getByRole("button", { name: "Something else", pressed: true }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Next" }).click();
      await expect(page.locator("svg.shop")).toContainText("Kepykla");
      expect(await fitsWidth(page)).toBe(true);
    });

    test("signing up: their name on the sign, then where they are", async ({ page }, info) => {
      await signInAs(page, "pending", "new");
      await page.goto("/owner/setup");
      const next = page.getByRole("button", { name: "Continue" });
      await expect(next).toBeInViewport({ ratio: 1 });
      await page.getByLabel("Restaurant name").fill("Olive");
      await expect(page.locator("svg.shop")).toContainText("Olive");
      expect(await fitsWidth(page)).toBe(true);
      await page.screenshot({ path: info.outputPath("name.png"), fullPage: true });
      await next.click();
      await expect(page.getByRole("heading", { name: "Where can we find you?" })).toBeVisible();
      expect(await fitsWidth(page)).toBe(true);
      await page.screenshot({ path: info.outputPath("find.png"), fullPage: true });
    });

    test("the looks: burgers and pizza in the window, and Next never leaves the screen", async ({
      page,
    }, info) => {
      await signInAs(page, "approved");
      await page.goto("/owner");
      await page.getByRole("link", { name: "Choose your look" }).click();
      const next = page.getByRole("button", { name: "Next" });
      await page.getByRole("button", { name: "Burgers" }).click();
      await page.getByRole("button", { name: "Pizza", exact: true }).click();
      await expect(page.getByText("Your colour comes from Burgers")).toBeVisible();
      await expect(next).toBeInViewport({ ratio: 1 });
      expect(await fitsWidth(page)).toBe(true);
      await page.screenshot({ path: info.outputPath("two-foods.png") });
      const kept = page.waitForRequest((r) => r.method() === "PATCH");
      await next.click();
      expect((await kept).postDataJSON()).toMatchObject({
        look: { foodKind: "burger", also: ["pizza"] },
      });
      await expect(page).toHaveURL(/\/owner$/);
    });

    for (const [name, path] of [
      ["location settings", `/owner/locations/${BRANCH}`],
      ["staff PINs", `/owner/pins/${BRANCH}`],
      ["connect a tablet", `/owner/tablet?location=${BRANCH}`],
      ["QR stand", `/owner/locations/${BRANCH}/stand`],
    ] as const) {
      test(name, async ({ page }) => {
        await signInAs(page, "approved");
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        expect(await fitsWidth(page)).toBe(true);
      });
    }
  });
}

test("the test order, from the scan to the ring", async ({ page }) => {
  await signInAs(page, "approved");
  const order = { id: "o1", number: "34", status: "WAITING", readyPendingUntil: null };
  let open: object[] = [];
  const answer = (json: unknown) => ({
    json,
    headers: {
      "access-control-allow-origin": new URL(page.url()).origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "content-type",
    },
  });
  await page.route(`**/v1/branches/${BRANCH}/orders`, (route) => route.fulfill(answer(open)));
  await page.route("**/v1/orders/o1/ready", (route) => {
    open = [{ ...order, status: "READY" }];
    return route.fulfill(answer({ ...order, readyPendingUntil: "2026-12-25T10:00:03Z" }));
  });
  for (const [width, height] of [
    [320, 568],
    [390, 780],
    [820, 1180],
    [1280, 800],
  ] as const) {
    open = [];
    await page.setViewportSize({ width, height });
    await page.goto(`/owner/test?location=${BRANCH}`);
    await expect(page.getByRole("img", { name: "QR code of your counter" })).toBeVisible();
    expect(await fitsWidth(page)).toBe(true);
    open = [order];
    await page.getByRole("button", { name: "READY" }).click();
    await expect(page.getByRole("heading", { name: "It rings!" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Open my restaurant" })).toBeVisible();
    expect(await fitsWidth(page)).toBe(true);
  }
});

test("the numbers on their receipts, also with the keyboard open", async ({ page }) => {
  await signInAs(page, "approved", "first");
  let sent: unknown;
  await page.route("**/v1/organizations/*/branches", (route) => {
    const headers = {
      "access-control-allow-origin": new URL(page.url()).origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "content-type",
    };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    sent = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: { id: "b1" }, headers });
  });
  for (const [width, height] of [
    [320, 568],
    [393, 852],
    [820, 1180],
    [1280, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/owner/setup/location");
    await page.getByRole("radio", { name: /with a letter/ }).check();
    expect(await fitsWidth(page)).toBe(true);
    const field = page.getByLabel("Number on your last receipt");
    await field.fill("B-120");
    // With a phone's keyboard open the drawing keeps its size, and field and button are reachable
    const paper = () =>
      page
        .locator(".story figure")
        .first()
        .evaluate((el) => (el as HTMLElement).offsetWidth);
    const before = await paper();
    if (width < 760) await page.setViewportSize({ width, height: Math.round(height * 0.55) });
    expect(await paper()).toBe(before);
    for (const part of [field, page.getByRole("button", { name: "Next" })]) {
      await part.scrollIntoViewIfNeeded();
      await expect(part).toBeInViewport({ ratio: 0.98 });
    }
  }
  await page.getByRole("button", { name: "Next" }).click();
  await expect
    .poll(() => sent)
    .toMatchObject({
      settings: {
        counter: "first",
        orderQr: "staff",
        numberFormat: { kind: "prefix", prefix: "B", digits: 3 },
      },
    });
});
