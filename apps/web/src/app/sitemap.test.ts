import { afterEach, describe, expect, it, vi } from "vitest";
import { LIVE_LOCALES } from "@ordorago/shared/locales";
import { placePath, placesOf } from "@/site/markets";
import { SITE_PAGES } from "@/site/paths";
import robots from "./robots";
import sitemap from "./sitemap";

afterEach(() => vi.unstubAllEnvs());

describe("what search engines are told", () => {
  it("lists every page in every live language, each naming its translations", () => {
    vi.stubEnv("SITE_ORIGIN", "https://ordorago.com");
    vi.stubEnv("APP_ORIGIN", "https://app.ordorago.com");
    const pages = sitemap();
    const paths = [...Object.values(SITE_PAGES), ...placesOf().map(placePath)];
    expect(pages).toHaveLength(paths.length * LIVE_LOCALES.length);
    for (const url of ["/lt", "/fr/restaurant-pager", "/lt/restaurants/lithuania"])
      expect(pages.map((p) => p.url)).toContain(`https://ordorago.com${url}`);
    expect(pages.find((p) => p.url === "https://ordorago.com/fr/support")?.alternates).toEqual({
      languages: {
        lt: "https://ordorago.com/lt/support",
        fr: "https://ordorago.com/fr/support",
        en: "https://ordorago.com/en/support",
        "x-default": "https://ordorago.com/support",
      },
    });
    expect(robots().sitemap).toBe("https://ordorago.com/sitemap.xml");
  });

  it("lists nothing on staging, which must not be found", () => {
    vi.stubEnv("SITE_ORIGIN", "");
    vi.stubEnv("APP_ORIGIN", "");
    expect(sitemap()).toEqual([]);
    expect(robots().sitemap).toBeUndefined();
  });
});
