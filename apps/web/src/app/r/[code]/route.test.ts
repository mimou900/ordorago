// @vitest-environment node
// The customer page route: server-rendered HTML with one inline script, no framework runtime.
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cookieJar = new Map<string, string>();
let acceptLanguage: string | null = null;
const setCookie = vi.fn((name: string, value: string) => void cookieJar.set(name, value));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name) } : undefined),
    set: setCookie,
  }),
  headers: async () => new Headers(acceptLanguage ? { "accept-language": acceptLanguage } : {}),
}));

const { GET } = await import("./route");

const BRANCH = {
  code: "demqr234",
  name: "Kepykla",
  logoUrl: null,
  pickupText: "Atsiimkite prie prekystalio",
  defaultLocale: "lt",
  languages: ["lt", "en"],
  numberFormat: { kind: "range", min: 1, max: 999 },
};

let fetchMock: ReturnType<typeof vi.fn>;
function apiAnswers(status: number, body?: unknown) {
  fetchMock = vi.fn(async () =>
    status === 0
      ? Promise.reject(new Error("ECONNREFUSED"))
      : new Response(body === undefined ? null : JSON.stringify(body), { status }),
  );
  vi.stubGlobal("fetch", fetchMock);
}

const get = (path: string) =>
  GET(new NextRequest(`http://localhost:3000${path}`), {
    params: Promise.resolve({ code: path.split("/")[2]?.split("?")[0] ?? "" }),
  });

const inlineScripts = (html: string) =>
  [...html.matchAll(/<script(?![^>]*type="application\/json")[^>]*>([\s\S]*?)<\/script>/g)].map(
    (m) => m[1] as string,
  );
const hash = (text: string) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

beforeEach(() => {
  cookieJar.clear();
  acceptLanguage = null;
  setCookie.mockClear();
  apiAnswers(200, BRANCH);
});
afterEach(() => vi.unstubAllGlobals());

describe("GET /r/{code}", () => {
  it("serves the Connect screen in the branch's language, with the restaurant first", async () => {
    const res = await get("/r/demqr234");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const html = await res.text();
    expect(html).toMatch(/<html lang="lt" dir="ltr">/);
    expect(html).toContain("<title>Sekite užsakymą · Kepykla</title>");
    expect(html).toContain("<b>Kepykla</b>");
    expect(html).toContain('id="number"');
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:4000/v1/public/branches/demqr234",
      expect.objectContaining({ next: { revalidate: 60 } }),
    );
  });

  it("ships no framework runtime: inline scripts only, within the 100 KB budget", async () => {
    const html = await (await get("/r/demqr234")).text();
    expect(html).not.toMatch(/<script[^>]+src=/);
    expect(html).not.toContain("/_next/");
    const total = inlineScripts(html).reduce((sum, s) => sum + gzipSync(s, { level: 9 }).length, 0);
    expect(total / 1024).toBeLessThan(100);
  });

  it("allows exactly its own scripts and style through the CSP", async () => {
    const res = await get("/r/demqr234");
    const html = await res.text();
    const csp = res.headers.get("content-security-policy") ?? "";
    const scripts = inlineScripts(html);
    expect(scripts).toHaveLength(2);
    expect(csp).toContain(`script-src ${scripts.map(hash).join(" ")};`);
    const style = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? "";
    expect(csp).toContain(`style-src ${hash(style)};`);
    expect(csp).toContain("connect-src http://localhost:4000;");
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    // The push service worker comes from this site only (Task 15)
    expect(csp).toContain("worker-src 'self'");
  });

  it("keeps what the restaurant typed from breaking out of the page config", async () => {
    apiAnswers(200, { ...BRANCH, name: "</script><script>alert(1)</script>" });
    const html = await (await get("/r/demqr234")).text();
    expect(html).not.toContain("<script>alert(1)");
    const config =
      /<script type="application\/json" id="ordorago-config">([\s\S]*?)<\/script>/.exec(html);
    expect(JSON.parse(config?.[1] ?? "{}").branch.name).toBe("</script><script>alert(1)</script>");
  });

  it("passes the location's review and social links to the page", async () => {
    const links = { review: "https://g.page/r/CU1abc/review", instagram: null };
    apiAnswers(200, { ...BRANCH, links });
    const html = await (await get("/r/demqr234")).text();
    const config = JSON.parse(
      /<script type="application\/json" id="ordorago-config">([\s\S]*?)<\/script>/.exec(
        html,
      )?.[1] ?? "{}",
    );
    expect(config.branch.links).toEqual(links);
  });

  it("wears the restaurant's own colours: its shop, the browser's bars, and nothing without one", async () => {
    const look = { foodKind: "sushi", also: [], dish: null, tint: null };
    apiAnswers(200, { ...BRANCH, restaurant: { name: "Mori Sushi", look } });
    const html = await (await get("/r/demqr234")).text();
    expect(html).toContain("--shop-card:#12604A");
    // The restaurant's name is on the sign, not the location's
    expect(html).toMatch(/class="shop".+>Mori Sushi<\/text>/);
    expect(html).not.toContain("Kepykla");
    expect(html.match(/<meta name="theme-color"[^>]+content="#12604A">/g)).toHaveLength(2);
    // An API of before decision 92 sends no look; a restaurant may not have chosen one; and a
    // newer API may know foods and colours this page doesn't
    const odd = [
      null,
      { ...look, foodKind: "future" },
      { ...look, also: ["future"] },
      { ...look, foodKind: "other", tint: "future" },
    ];
    for (const none of [{}, ...odd.map((l) => ({ restaurant: { name: "Kepykla", look: l } }))]) {
      apiAnswers(200, { ...BRANCH, ...none });
      expect(await (await get("/r/demqr234")).text()).toContain('class="shop"');
    }
  });

  it("hands the page only what it needs: no internal ids", async () => {
    const html = await (await get("/r/demqr234")).text();
    const config = JSON.parse(
      /<script type="application\/json" id="ordorago-config">([\s\S]*?)<\/script>/.exec(
        html,
      )?.[1] ?? "{}",
    );
    expect(Object.keys(config).sort()).toEqual([
      "apiUrl",
      "branch",
      "languages",
      "locale",
      "messages",
      "pushKey",
    ]);
    expect(Object.keys(config.branch).sort()).toEqual([
      "code",
      "dish",
      "links",
      "logoUrl",
      "name",
      "numberFormat",
      "pickupText",
      // The one printed code may open an order here (decision 63)
      "scan",
      "shop",
    ]);
    expect(Object.keys(config.messages)).toContain("ready");
    expect(Object.keys(config.messages)).not.toContain("signIn");
  });

  it.each([
    ["en", null, "en"],
    [null, "en-GB,en;q=0.9", "en"],
    [null, "fr-FR", "lt"], // French is live, but this branch doesn't offer it: its main language
    ["fr", null, "lt"],
  ])("cookie %j, browser %j → %s", async (cookie, browser, lang) => {
    if (cookie) cookieJar.set("NEXT_LOCALE", cookie);
    acceptLanguage = browser;
    const html = await (await get("/r/demqr234")).text();
    expect(html).toMatch(new RegExp(`<html lang="${lang}"`));
  });

  it("offers the branch's languages as links", async () => {
    const html = await (await get("/r/demqr234")).text();
    expect(html).toContain('href="?lang=lt"');
    expect(html).toContain('href="?lang=en"');
    expect(html).not.toContain('href="?lang=fr"');
  });

  it("?lang= remembers a live language and returns to the clean address", async () => {
    const res = await get("/r/DEMQR234?lang=en");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/r/demqr234");
    expect(setCookie).toHaveBeenCalledWith(
      "NEXT_LOCALE",
      "en",
      expect.objectContaining({ httpOnly: true, path: "/" }),
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("?lang= with anything else changes nothing", async () => {
    const res = await get("/r/demqr234?lang=xx");
    expect(res.status).toBe(303);
    expect(setCookie).not.toHaveBeenCalled();
  });

  it("reads codes in any case", async () => {
    await get("/r/DEMQR234");
    expect(fetchMock.mock.calls[0]?.[0]).toBe("http://localhost:4000/v1/public/branches/demqr234");
  });

  it("an unknown code answers 404 with a friendly page and no script", async () => {
    apiAnswers(404, { code: "not_found" });
    const res = await get("/r/unknown2");
    expect(res.status).toBe(404);
    const html = await res.text();
    expect(html).toContain("We can&#39;t find this restaurant");
    expect(inlineScripts(html)).toHaveLength(0);
    expect(res.headers.get("content-security-policy")).toContain("script-src 'none'");
  });

  it.each(["short", "has.dots", "x".repeat(40)])(
    "a malformed code %j answers 404 without asking the API",
    async (code) => {
      const res = await get(`/r/${code}`);
      expect(res.status).toBe(404);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([0, 500])("the API unreachable (%s) answers 503 with a calm page", async (status) => {
    apiAnswers(status, { code: "internal_error" });
    const res = await get("/r/demqr234");
    expect(res.status).toBe(503);
    expect(await res.text()).toContain("This page didn&#39;t load");
  });
});
