import { describe, expect, it } from "vitest";
import { branchLinksUpdateSchema, normalizeLink, ratingSchema } from "./links.ts";

const ok = (url: string | null) => ({ ok: true, url });
const bad = (error: string) => ({ ok: false, error });

describe("normalizeLink", () => {
  it("treats empty input as no link", () => {
    expect(normalizeLink("instagram", "")).toEqual(ok(null));
    expect(normalizeLink("website", "   ")).toEqual(ok(null));
  });

  it("adds https:// when the scheme is missing and trims", () => {
    expect(normalizeLink("instagram", "  instagram.com/cafevilnius ")).toEqual(
      ok("https://instagram.com/cafevilnius"),
    );
    expect(normalizeLink("website", "cafevilnius.lt")).toEqual(ok("https://cafevilnius.lt/"));
  });

  it("refuses http and other schemes", () => {
    expect(normalizeLink("website", "http://cafevilnius.lt")).toEqual(bad("https"));
    expect(normalizeLink("website", "javascript:alert(1)")).toEqual(bad("https"));
    expect(normalizeLink("instagram", "ftp://instagram.com/x")).toEqual(bad("https"));
  });

  it("refuses credentials, ports, IP addresses, local names and garbage", () => {
    expect(normalizeLink("website", "https://user:pw@cafe.lt")).toEqual(bad("invalid"));
    expect(normalizeLink("website", "https://cafe.lt:8443/")).toEqual(bad("invalid"));
    expect(normalizeLink("website", "https://127.0.0.1/")).toEqual(bad("invalid"));
    expect(normalizeLink("website", "https://[::1]/")).toEqual(bad("invalid"));
    expect(normalizeLink("website", "https://localhost/")).toEqual(bad("invalid"));
    expect(normalizeLink("website", "https://intranet/")).toEqual(bad("invalid"));
    expect(normalizeLink("website", "https://exa mple.com")).toEqual(bad("invalid"));
  });

  it("refuses links longer than 500 characters", () => {
    expect(normalizeLink("website", `https://cafe.lt/${"a".repeat(500)}`)).toEqual(bad("tooLong"));
  });

  it("keeps social links on their own sites, with a profile path", () => {
    expect(normalizeLink("instagram", "https://www.instagram.com/cafe/")).toEqual(
      ok("https://www.instagram.com/cafe/"),
    );
    expect(normalizeLink("facebook", "https://m.facebook.com/cafe")).toEqual(
      ok("https://m.facebook.com/cafe"),
    );
    expect(normalizeLink("facebook", "fb.com/cafe")).toEqual(ok("https://fb.com/cafe"));
    expect(normalizeLink("tiktok", "https://www.tiktok.com/@cafe")).toEqual(
      ok("https://www.tiktok.com/@cafe"),
    );
    expect(normalizeLink("instagram", "https://instagram.com/")).toEqual(bad("host"));
    expect(normalizeLink("instagram", "https://example.com/cafe")).toEqual(bad("host"));
    expect(normalizeLink("facebook", "https://facebook.com.evil.io/cafe")).toEqual(bad("host"));
    expect(normalizeLink("tiktok", "https://instagram.com/cafe")).toEqual(bad("host"));
  });

  it("accepts the Google review links owners get, and nothing else", () => {
    for (const url of [
      "https://g.page/r/CU1abcDEF/review",
      "https://maps.app.goo.gl/AbC123",
      "https://goo.gl/maps/AbC123",
      "https://www.google.com/maps/place/Cafe/@54.68,25.28,17z",
      "https://www.google.lt/maps/place/Cafe",
      "https://maps.google.com/?cid=123",
      "https://search.google.com/local/writereview?placeid=ChIJ123",
    ]) {
      expect(normalizeLink("review", url)).toEqual(ok(url));
    }
    expect(normalizeLink("review", "https://www.google.com/search?q=cafe")).toEqual(bad("host"));
    expect(normalizeLink("review", "https://goo.gl/xyz")).toEqual(bad("host"));
    expect(normalizeLink("review", "https://maps.google.com/url?q=https://evil.example")).toEqual(
      bad("host"),
    );
    expect(normalizeLink("review", "https://www.google.com/url?q=https://evil.example")).toEqual(
      bad("host"),
    );
    expect(normalizeLink("review", "https://g.page.evil.io/r/x")).toEqual(bad("host"));
    expect(normalizeLink("review", "https://tripadvisor.com/cafe")).toEqual(bad("host"));
  });
});

describe("branchLinksUpdateSchema", () => {
  it("normalizes what is sent and clears with null or an empty string", () => {
    expect(
      branchLinksUpdateSchema.parse({ instagram: "instagram.com/cafe", website: "", tiktok: null }),
    ).toEqual({ instagram: "https://instagram.com/cafe", website: null, tiktok: null });
  });

  it("reports the field and the reason", () => {
    const r = branchLinksUpdateSchema.safeParse({ facebook: "https://example.com/cafe" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]).toMatchObject({ path: ["facebook"], message: "host" });
  });
});

describe("ratingSchema", () => {
  it("takes a whole number from 1 to 5", () => {
    expect(ratingSchema.parse({ rating: 4 })).toEqual({ rating: 4 });
    for (const rating of [0, 6, 3.5, "4", null]) {
      expect(ratingSchema.safeParse({ rating }).success).toBe(false);
    }
  });
});
