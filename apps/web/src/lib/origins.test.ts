// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SITE_PAGES } from "../site/paths";
import { linkOrigin, originRedirects, originsFrom } from "./origins";

const live = { SITE_ORIGIN: "https://ordorago.com", APP_ORIGIN: "https://app.ordorago.com" };

describe("the live site's two addresses", () => {
  it("are off when neither is set: links use the request's own address", () => {
    expect(originsFrom({})).toBeNull();
    expect(originsFrom({ SITE_ORIGIN: "", APP_ORIGIN: "" })).toBeNull();
    expect(originRedirects(null)).toEqual([]);
    expect(linkOrigin("https://staging.ordorago.com", {})).toBe("https://staging.ordorago.com");
  });

  it("put the website's address in QR codes made on the app's address", () => {
    expect(linkOrigin("https://app.ordorago.com", live)).toBe("https://ordorago.com");
  });

  it.each([
    { SITE_ORIGIN: live.SITE_ORIGIN },
    { APP_ORIGIN: live.APP_ORIGIN },
    { ...live, APP_ORIGIN: live.SITE_ORIGIN },
    { ...live, APP_ORIGIN: "http://app.ordorago.com" },
    { ...live, APP_ORIGIN: "https://app.ordorago.com/" },
    { ...live, SITE_ORIGIN: "ordorago.com" },
  ])("refuse a setup that would send people in circles or nowhere: %o", (env) => {
    expect(() => originsFrom(env)).toThrow();
  });

  it("know every page of the website, with and without a language", () => {
    // Written out, because Next.js reads such patterns before the code runs
    const sources = originRedirects(originsFrom(live)).map((r) => r.source);
    const proxy = readFileSync(new URL("../proxy.ts", import.meta.url), "utf8");
    for (const path of Object.values(SITE_PAGES)
      .map((p) => p.slice(1))
      .filter(Boolean)) {
      const named = new RegExp(`[(|]${path}[|)]|/${path}/:path\\*`);
      expect(
        sources.filter((s) => named.test(s)),
        path,
      ).toHaveLength(2);
      expect(
        proxy.split("\n").filter((l) => named.test(l)),
        path,
      ).toHaveLength(2);
    }
  });

  it("move pages that need the API to the app, and its bare address to the website", () => {
    const redirects = originRedirects(originsFrom(live));
    const site = [{ type: "host", value: "ordorago\\.com" }];
    for (const path of ["/r", "/sign-in", "/owner", "/staff", "/tablet", "/invite"]) {
      expect(redirects).toContainEqual({
        source: `${path}/:path*`,
        has: site,
        destination: `https://app.ordorago.com${path}/:path*`,
        permanent: false,
      });
    }
    expect(redirects).toContainEqual({
      source: "/",
      has: [{ type: "host", value: "app\\.ordorago\\.com" }],
      destination: "https://ordorago.com/",
      permanent: false,
    });
  });

  it("move the website's pages off the app's address, in every language", () => {
    const app = [{ type: "host", value: "app\\.ordorago\\.com" }];
    const fromApp = originRedirects(originsFrom(live)).filter(
      (r) => r.has[0]?.value === app[0]?.value,
    );
    expect(fromApp.map((r) => r.destination)).toEqual([
      "https://ordorago.com/",
      "https://ordorago.com/:page",
      "https://ordorago.com/restaurants/:path*",
      "https://ordorago.com/:locale",
      "https://ordorago.com/:locale/:page",
      "https://ordorago.com/:locale/restaurants/:path*",
    ]);
  });

  it("leave the App Clip link file alone on both addresses", () => {
    const sources = originRedirects(originsFrom(live)).map((r) => r.source);
    expect(sources.some((s) => s.includes("well-known") || s === "/:path*")).toBe(false);
  });
});
