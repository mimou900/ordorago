// @vitest-environment node
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { proxy } from "./proxy";

const visit = (path: string, headers: Record<string, string> = {}) =>
  proxy(new NextRequest(`https://ordorago.com${path}`, { headers }));
const sentTo = (path: string, headers?: Record<string, string>) =>
  visit(path, headers).headers.get("location");

describe("the website's address without a language", () => {
  it("leads to the phone's language", () => {
    expect(sentTo("/", { "accept-language": "lt-LT,lt;q=0.9,en;q=0.8" })).toBe(
      "https://ordorago.com/lt",
    );
    expect(sentTo("/support?a=1", { "accept-language": "fr-FR" })).toBe(
      "https://ordorago.com/fr/support?a=1",
    );
  });

  it("keeps the country or city asked for", () => {
    expect(sentTo("/restaurants/lithuania", { "accept-language": "lt" })).toBe(
      "https://ordorago.com/lt/restaurants/lithuania",
    );
    expect(
      visit("/fr/restaurants/france").headers.get("x-middleware-request-x-ordorago-locale"),
    ).toBe("fr");
  });

  it("uses the country only when we speak none of the phone's languages", () => {
    expect(sentTo("/", { "accept-language": "ja", "x-vercel-ip-country": "LT" })).toBe(
      "https://ordorago.com/lt",
    );
    expect(sentTo("/", { "accept-language": "en-GB", "x-vercel-ip-country": "LT" })).toBe(
      "https://ordorago.com/en",
    );
    expect(sentTo("/", { "x-vercel-ip-country": "JP" })).toBe("https://ordorago.com/en");
  });

  it("puts the visitor's own choice before both", () => {
    expect(
      sentTo("/", {
        cookie: "NEXT_LOCALE=fr",
        "accept-language": "lt",
        "x-vercel-ip-country": "LT",
      }),
    ).toBe("https://ordorago.com/fr");
  });

  it("is never remembered for the next visitor", () => {
    const answer = visit("/");
    expect(answer.status).toBe(307);
    expect(answer.headers.get("cache-control")).toBe("private, no-store");
  });
});

describe("an address with a language", () => {
  it("shows that language to everyone, search engines included", () => {
    const answer = visit("/lt/support", {
      cookie: "NEXT_LOCALE=fr",
      "accept-language": "en",
      "x-ordorago-locale": "fr",
    });
    expect(answer.headers.get("location")).toBeNull();
    expect(answer.headers.get("x-middleware-next")).toBe("1");
    expect(answer.headers.get("x-middleware-request-x-ordorago-locale")).toBe("lt");
  });

  it("leaves languages that are not live, and unknown pages, to the 404", () => {
    for (const path of ["/de", "/de/support", "/lt/owner"]) {
      const answer = visit(path);
      expect(answer.headers.get("x-middleware-next")).toBe("1");
      expect(answer.headers.get("x-middleware-request-x-ordorago-locale")).toBeNull();
    }
  });
});

describe("going from the website to the app", () => {
  it("keeps the language, then drops it from the address", () => {
    const answer = visit("/sign-in?start&lang=lt");
    expect(answer.headers.get("location")).toBe("https://ordorago.com/sign-in?start=");
    expect(answer.cookies.get("NEXT_LOCALE")?.value).toBe("lt");
  });

  it("ignores a language we don't have", () => {
    const answer = visit("/owner?lang=xx");
    expect(answer.headers.get("location")).toBe("https://ordorago.com/owner");
    expect(answer.cookies.get("NEXT_LOCALE")).toBeUndefined();
  });
});
