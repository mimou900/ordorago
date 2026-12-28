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
  await expect(film).toHaveAttribute("src", /^\/site\/film\/en(\.av1|\.hevc)?\.mp4$/);
  await expect
    .poll(() => film.evaluate((el: HTMLVideoElement) => el.currentTime), { timeout: 15_000 })
    .toBeGreaterThan(0.5);
  await page.getByRole("button", { name: "Pause the film" }).click();
  expect(await film.evaluate((el: HTMLVideoElement) => el.paused)).toBe(true);

  // Each problem sits next to its answer, both whole on one screen however fast it scrolls by
  for (const pair of await page.locator("#why li").all()) {
    const { fits, sideBySide } = await pair.evaluate((el) => {
      const [today, ours] = [...(el.firstElementChild?.children ?? [])].map((half) =>
        half.getBoundingClientRect(),
      );
      return {
        fits: el.getBoundingClientRect().height < window.innerHeight,
        sideBySide: !!today && !!ours && today.top === ours.top && today.right <= ours.left + 1,
      };
    });
    expect(fits && sideBySide).toBe(true);
  }

  // Scrolling plays one order: the pinned phone ends on the customer's way to the counter
  const journey = page.locator("#how [data-pinned]");
  const scrollThrough = (part: number) =>
    journey.evaluate((el, p) => {
      const top = el.getBoundingClientRect().top + window.scrollY;
      window.scrollTo(0, top + (el.clientHeight - window.innerHeight) * p);
    }, part);
  const step = (name: string) => page.locator("#how li").filter({ hasText: name });
  await scrollThrough(0.1);
  await expect(step("They scan")).toHaveCSS("opacity", "1");
  await scrollThrough(0.6);
  await expect(step("You tap READY")).toHaveCSS("opacity", "1");
  await expect(step("They scan")).toHaveCSS("opacity", "0");
  await scrollThrough(0.95);
  await expect(step("coming")).toHaveCSS("opacity", "1");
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

// Safari's own bars leave an iPhone 15 Pro about 660 px, and a small iPhone about 550
for (const [width, height] of [
  [393, 659],
  [375, 553],
] as const)
  test(`the pinned phone never covers its words at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const lang of ["en", "fr", "lt"]) {
      await page.goto(`/${lang}`);
      const gap = await page.locator("#how [data-pinned]").evaluate((el) => {
        window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY + 20);
        const words = el.querySelector("h2")?.getBoundingClientRect().top ?? 0;
        const phone = [...el.querySelectorAll("img")].map((i) => i.getBoundingClientRect());
        return {
          words: words - Math.max(...phone.map((box) => box.bottom)),
          height: Math.min(...phone.map((box) => box.height)),
        };
      });
      expect(gap.words, lang).toBeGreaterThanOrEqual(0);
      expect(gap.height, lang).toBeGreaterThan(150);
    }
  });

test("changing the language changes the words and the screens", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("banner")
    .getByRole("button", { name: /English/ })
    .click();
  await page.getByRole("banner").getByRole("button", { name: "Lietuvių" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Be šaukimo. Be pultelių.");
  await expect(page.locator('#how img[src^="/site/screens/lt/"]')).toHaveCount(3);
  await expect(page.locator('#how img:not([src^="/site/screens/lt/"])')).toHaveCount(0);
  // The address says so too, and the choice holds on the way to the app
  await expect(page).toHaveURL(/\/lt$/);
  await page.goto("/support");
  await expect(page).toHaveURL(/\/lt\/support$/);
});

test.describe("a phone in French", () => {
  test.use({ locale: "fr-FR" });

  test("opens the site in French, and the sign-up after it", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/fr$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await expect(page.locator("video")).toHaveAttribute(
      "src",
      /^\/site\/film\/fr(\.av1|\.hevc)?\.mp4$/,
    );
    await page.locator("#hero-cta a").first().click();
    await expect(page).toHaveURL(/\/sign-in\?start/);
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  });
});

test("a page tells search engines its own language and its translations", async ({ request }) => {
  const html = await (await request.get("/lt", { headers: { "accept-language": "fr" } })).text();
  expect(html).toContain('<html lang="lt"');
  expect(html).toMatch(/<link rel="canonical" href="[^"]+\/lt"/);
  for (const [lang, path] of [
    ["lt", "/lt"],
    ["fr", "/fr"],
    ["en", "/en"],
  ])
    expect(html).toMatch(new RegExp(`hrefLang="${lang}" href="[^"]+${path}"`, "i"));
  expect(html).toMatch(/hrefLang="x-default"/i);
  expect((await request.get("/sitemap.xml")).status()).toBe(200);
  expect((await request.get("/robots.txt")).status()).toBe(200);
  expect((await request.get("/de")).status()).toBe(404);
});

test("a country's page is found, read and shared; an unknown one is not there", async ({
  page,
  request,
}) => {
  await page.goto("/lt/restaurants/lithuania");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("ORDORAGO Lietuvoje");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    /\/lt\/restaurants\/lithuania$/,
  );
  const data = JSON.parse(
    (await page.locator('script[type="application/ld+json"]').textContent()) ?? "",
  );
  expect(data["@graph"].map((t: { "@type": string }) => t["@type"])).toEqual([
    "BreadcrumbList",
    "FAQPage",
  ]);
  const picture = await page.locator('meta[property="og:image"]').getAttribute("content");
  expect((await request.get(new URL(picture ?? "").pathname)).status()).toBe(200);
  expect((await request.get("/en/restaurants/atlantis")).status()).toBe(404);
  expect((await request.get("/en/restaurants/france/paris")).status()).toBe(404);
  expect(await (await request.get("/llms.txt")).text()).toContain("# ORDORAGO");
  expect((await request.get("/icon.png")).status()).toBe(200);
});

test("the menu leads to a section", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Menu" }).click();
  await page.locator("#site-menu").getByRole("link", { name: "Pricing" }).click();
  await expect(page.locator("#site-menu")).toBeHidden();
  await expect(page.getByRole("heading", { name: "Free for 30 days. No card." })).toBeInViewport();
});

test("Start free opens the restaurant's sign-up, with the founding offer", async ({ page }) => {
  await page.goto("/");
  await page.locator("#hero-cta").getByRole("link", { name: "Start free" }).click();
  await expect(page).toHaveURL(/\/sign-in\?start/);
  await expect(
    page.getByRole("heading", { name: "Let’s get your counter ringing." }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Start free for 30 days" })).toBeVisible();
});

for (const path of [
  "/restaurant-pager",
  "/restaurants",
  "/restaurants/france",
  "/support",
  "/privacy",
  "/terms",
  "/legal",
  "/sign-in?start",
]) {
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

test("the hero film is the first screen: wide, whole, with its buttons in reach", async ({
  page,
}) => {
  await page.goto("/fr");
  for (const [width, height, wide] of [
    [393, 659, 393],
    // Chrome on an iPhone, opened with the keyboard up, says the screen is this short
    [393, 431, 393],
    [375, 553, 375],
    [320, 568, 320],
    [430, 739, 430],
    [844, 390, 520],
    [820, 1106, 700],
    [1024, 768, 480],
    [1280, 720, 440],
    [1440, 900, 580],
  ] as const) {
    await page.setViewportSize({ width, height });
    const film = await page.locator("video").first().boundingBox();
    const next = await page.locator("#how").boundingBox();
    const pause = await page.locator("video ~ button").boundingBox();
    const cta = await page.locator("#hero-cta a").first().boundingBox();
    if (!film || !next || !pause || !cta) throw new Error("not on screen");
    const size = `${width}x${height}`;
    expect(film.width, size).toBeGreaterThanOrEqual(wide);
    // Nothing hides under the next section
    for (const box of [film, pause, cta]) {
      expect(box.y + box.height, size).toBeLessThanOrEqual(next.y);
    }
  }
});

test("the pinned phone keeps its size when the screen is reported too short", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 431 });
  await page.goto("/en");
  const stage = await page.locator("#how [data-pinned] > div").boundingBox();
  expect(stage?.height).toBeGreaterThanOrEqual(560);
});
