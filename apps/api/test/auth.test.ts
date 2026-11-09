import { schema } from "@ordorago/db";
import { eq, sql } from "@ordorago/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  API_URL,
  WEB_URL,
  buildTestApp,
  confirmLink,
  formFields,
  freshIp,
  openLink,
  pressSignIn,
  requestLink,
  sessionCookie,
  signIn,
  type TestContext,
} from "./helpers.ts";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await buildTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const email = () => `owner-${Math.random().toString(36).slice(2)}@example.com`;

const noSession = (res: { headers: Record<string, unknown> }) =>
  expect(String(res.headers["set-cookie"] ?? "")).not.toMatch(/session_token=[^;]/);

/** Expires only this address's link: other test files share the database. */
const expireLinkFor = (address: string) =>
  ctx.db.execute(
    sql`update verification set expires_at = now() - interval '1 second'
        where value like ${`%${address}%`}`,
  );

describe("magic link sign-in", () => {
  it("emails a link to the confirmation page and answers without revealing anything else", async () => {
    const { res, link } = await requestLink(ctx, email());
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: true });
    expect(link).toMatch(new RegExp(`^${API_URL}/v1/auth/magic-link/confirm\\?token=`));
  });

  it("picks the email language from Accept-Language", async () => {
    await requestLink(ctx, email(), { headers: { "accept-language": "lt-LT,lt;q=0.9" } });
    expect(ctx.sent.at(-1)?.locale).toBe("lt");
  });

  it("links last 15 minutes", async () => {
    const address = email();
    const before = Date.now();
    await requestLink(ctx, address);
    const rows = await ctx.db.execute<{ expires_at: string }>(
      sql`select expires_at from verification where value like ${`%${address}%`}`,
    );
    const ttl = new Date(String(rows[0]?.expires_at)).getTime() - before;
    expect(ttl).toBeGreaterThan(14.9 * 60_000);
    expect(ttl).toBeLessThanOrEqual(15 * 60_000 + 2_000);
    // The email states the same lifetime
    expect(ctx.sent.at(-1)?.validMinutes).toBe(15);
  });

  it("pressing the button signs in with an HttpOnly, SameSite cookie and redirects to the web app", async () => {
    const { link } = await requestLink(ctx, email());
    const res = await confirmLink(ctx, link as string);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`${WEB_URL}/owner`);
    const raw = String(res.headers["set-cookie"]);
    expect(raw).toMatch(/session_token=/);
    expect(raw).toMatch(/HttpOnly/i);
    expect(raw).toMatch(/SameSite=Lax/i);
  });

  it("without COOKIE_DOMAIN the cookie stays on the API's own host", async () => {
    const { link } = await requestLink(ctx, email());
    expect(String((await confirmLink(ctx, link as string)).headers["set-cookie"])).not.toMatch(
      /Domain=/i,
    );
  });

  it("with COOKIE_DOMAIN the cookie is shared with the web app's host under that domain", async () => {
    const shared = await buildTestApp({ env: { COOKIE_DOMAIN: "localhost" } });
    try {
      const { link } = await requestLink(shared, email());
      const raw = String((await confirmLink(shared, link as string)).headers["set-cookie"]);
      expect(raw).toMatch(/session_token=[^;]+;[^,]*Domain=localhost/i);
      expect(raw).toMatch(/HttpOnly/i);
      expect(raw).toMatch(/SameSite=Lax/i);
    } finally {
      await shared.close();
    }
  });

  it("a link works only once", async () => {
    const { link } = await requestLink(ctx, email());
    const page = await openLink(ctx, link as string);
    sessionCookie(await pressSignIn(ctx, formFields(page.body)));
    const second = await pressSignIn(ctx, formFields(page.body));
    noSession(second);
    expect(second.headers.location).toMatch(/error=/);
  });

  it("an expired link does not sign in", async () => {
    const address = email();
    const { link } = await requestLink(ctx, address);
    const page = await openLink(ctx, link as string);
    await expireLinkFor(address);
    const res = await pressSignIn(ctx, formFields(page.body));
    noSession(res);
    expect(res.headers.location).toMatch(/error=/);
  });

  it("the old one-step verify URL is not routed", async () => {
    const { link } = await requestLink(ctx, email());
    const token = new URL(link as string).searchParams.get("token") as string;
    const res = await openLink(ctx, `${API_URL}/v1/auth/magic-link/verify?token=${token}`);
    expect(res.statusCode).toBe(404);
    noSession(res);
  });
});

describe("confirmation page", () => {
  it("asks 'Sign in as <email>?' with one button, and signs nobody in", async () => {
    const address = email();
    const { link } = await requestLink(ctx, address);
    const res = await openLink(ctx, link as string);
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^text\/html/);
    expect(res.body.replaceAll("<wbr>", "")).toContain(`Sign in as ${address}?`);
    // Long addresses wrap after "@" and dots, not mid-word
    expect(res.body).toContain("@<wbr>example.<wbr>com");
    expect(res.body.match(/<button/g)).toHaveLength(1);
    expect(res.body).toContain('method="post" action="/v1/auth/magic-link/confirm"');
    noSession(res);
  });

  it("email security scanners that prefetch the link (GET and HEAD, several times) do not use it up", async () => {
    const { link } = await requestLink(ctx, email());
    await openLink(ctx, link as string);
    await openLink(ctx, link as string, { method: "HEAD" });
    await openLink(ctx, link as string, { headers: { "user-agent": "SafeLinks-Scanner/1.0" } });
    const page = await openLink(ctx, link as string);
    const res = await pressSignIn(ctx, formFields(page.body));
    expect(res.statusCode).toBe(302);
    sessionCookie(res);
  });

  it("protects the page: no caching, no referrer to other sites (the token is in the URL), no framing, strict CSP", async () => {
    const { link } = await requestLink(ctx, email());
    const res = await openLink(ctx, link as string);
    expect(res.headers["cache-control"]).toBe("no-store");
    // Not "no-referrer": with it browsers send Origin: null on the button's POST (found in
    // a real-browser run), and the same-origin check would refuse every sign-in
    expect(res.headers["referrer-policy"]).toBe("same-origin");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    const csp = String(res.headers["content-security-policy"]);
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(res.body).not.toMatch(/<script/i);
  });

  it("the emailed link carries the sign-in language, and the page uses it over the browser's", async () => {
    const { link } = await requestLink(ctx, email(), { headers: { "accept-language": "fr-FR" } });
    expect(new URL(link as string).searchParams.get("lang")).toBe("fr");
    const res = await openLink(ctx, link as string, { headers: { "accept-language": "lt-LT" } });
    expect(res.body).toContain('lang="fr"');
    // lang is ours: the button still signs in (it is not passed on to Better Auth)
    sessionCookie(await pressSignIn(ctx, formFields(res.body)));
  });

  it("ignores an unknown lang value and falls back to the browser", async () => {
    const { link } = await requestLink(ctx, email());
    const url = new URL(link as string);
    url.searchParams.set("lang", "xx");
    const res = await openLink(ctx, url.toString(), { headers: { "accept-language": "lt" } });
    expect(res.body).toContain('lang="lt"');
  });

  it("with no language in the link, speaks the browser's language", async () => {
    const { link } = await requestLink(ctx, email());
    const url = new URL(link as string);
    url.searchParams.delete("lang");
    const res = await openLink(ctx, url.toString(), { headers: { "accept-language": "fr-FR" } });
    expect(res.body).toContain('lang="fr"');
    expect(res.body).toContain("Se connecter");
  });

  it("escapes the email address in the page", async () => {
    const address = `o'brien+${Math.random().toString(36).slice(2)}@example.com`;
    const { link } = await requestLink(ctx, address);
    const res = await openLink(ctx, link as string);
    const text = res.body.replaceAll("<wbr>", "");
    expect(text).toContain(address.replace("'", "&#39;"));
    expect(text).not.toContain(`as ${address}?`);
  });

  it("an expired or used link shows a page that offers a new link, with no form", async () => {
    const address = email();
    const { link } = await requestLink(ctx, address);
    await expireLinkFor(address);
    const res = await openLink(ctx, link as string);
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("expired or was already used");
    expect(res.body).toContain(`href="${WEB_URL}/sign-in"`);
    expect(res.body).not.toContain("<form");
  });

  it("a made-up token shows the same page", async () => {
    const res = await openLink(ctx, `${API_URL}/v1/auth/magic-link/confirm?token=made-up`);
    expect(res.body).toContain("expired or was already used");
  });

  it.each([
    ["another site", "https://evil.example"],
    ["no Origin header", null],
  ])("the button's POST from %s is refused and does not use up the link", async (_case, origin) => {
    const { link } = await requestLink(ctx, email());
    const fields = formFields((await openLink(ctx, link as string)).body);
    const refused = await pressSignIn(ctx, fields, origin);
    expect(refused.statusCode).toBe(403);
    // A page a person can act on, not raw JSON
    expect(refused.headers["content-type"]).toMatch(/^text\/html/);
    expect(refused.body).toContain("Open the sign-in link from your email");
    noSession(refused);
    sessionCookie(await pressSignIn(ctx, fields));
  });

  it("a confirm link edited to redirect to another site is refused", async () => {
    const { link } = await requestLink(ctx, email());
    const fields = formFields((await openLink(ctx, link as string)).body);
    const res = await pressSignIn(ctx, { ...fields, callbackURL: "https://evil.example/" });
    expect(res.statusCode).toBe(403);
    noSession(res);
  });

  it("only form posts are accepted on the button endpoint", async () => {
    const { link } = await requestLink(ctx, email());
    const fields = formFields((await openLink(ctx, link as string)).body);
    const res = await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/magic-link/confirm",
      remoteAddress: freshIp(),
      headers: { origin: API_URL, "content-type": "text/plain" },
      payload: new URLSearchParams(fields).toString(),
    });
    expect(res.statusCode).toBe(415);
  });
});

describe("sign-in requests and sessions", () => {
  it("stores only a hash of the token, so a database leak gives no usable links", async () => {
    const { link } = await requestLink(ctx, email());
    const token = new URL(link as string).searchParams.get("token") as string;
    const rows = await ctx.db.select().from(schema.verification);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.identifier).not.toBe(token);
      expect(row.value).not.toContain(token);
    }
  });

  it("refuses a redirect to another site after sign-in", async () => {
    const { res, link } = await requestLink(ctx, email(), { callbackURL: "https://evil.example/" });
    expect(res.statusCode).toBe(403);
    expect(link).toBeUndefined();
  });

  it("refuses sign-in requests from another web origin", async () => {
    const { res, link } = await requestLink(ctx, email(), {
      headers: { origin: "https://evil.example" },
    });
    expect(res.statusCode).toBe(403);
    expect(link).toBeUndefined();
  });

  it("sign-out ends the session", async () => {
    const { cookie } = await signIn(ctx, email());
    const out = await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/sign-out",
      headers: { cookie, origin: WEB_URL },
      remoteAddress: freshIp(),
    });
    expect(out.statusCode).toBe(200);
    const after = await ctx.app.inject({
      method: "GET",
      url: "/v1/organizations",
      headers: { cookie },
      remoteAddress: freshIp(),
    });
    expect(after.statusCode).toBe(401);
  });

  it("creates the user with only the email the owner gave", async () => {
    const address = email();
    await signIn(ctx, address);
    const [user] = await ctx.db.select().from(schema.user).where(eq(schema.user.email, address));
    expect(user?.emailVerified).toBe(true);
  });
});

describe("auth surface", () => {
  it.each([
    ["GET", "/v1/auth/list-sessions"],
    ["POST", "/v1/auth/update-user"],
    ["POST", "/v1/auth/revoke-sessions"],
    ["POST", "/v1/auth/delete-user"],
    ["GET", "/v1/auth/ok"],
  ] as const)("%s %s is not exposed (404)", async (method, url) => {
    const { cookie } = await signIn(ctx, email());
    const res = await ctx.app.inject({
      method,
      url,
      headers: { cookie, origin: WEB_URL },
      remoteAddress: freshIp(),
      ...(method === "POST" ? { payload: {} } : {}),
    });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: "not_found" });
  });

  it("accepts only JSON bodies: a text/plain post (a classic cross-site form) gets 415", async () => {
    const address = email();
    const before = ctx.sent.length;
    const res = await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/sign-in/magic-link",
      remoteAddress: freshIp(),
      headers: { origin: WEB_URL, "content-type": "text/plain" },
      payload: JSON.stringify({ email: address, callbackURL: `${WEB_URL}/owner` }),
    });
    expect(res.statusCode).toBe(415);
    expect(ctx.sent.length).toBe(before);
  });

  it("the same refusal applies to the API's own endpoints", async () => {
    const { cookie } = await signIn(ctx, email());
    const res = await ctx.app.inject({
      method: "POST",
      url: "/v1/organizations",
      remoteAddress: freshIp(),
      headers: { cookie, origin: WEB_URL, "content-type": "text/plain" },
      payload: JSON.stringify({ name: "Kepykla", country: "LT" }),
    });
    expect(res.statusCode).toBe(415);
  });
});

describe("rate limits", () => {
  it("allows 5 sign-in emails per minute per IP, then answers 429", async () => {
    const ip = freshIp();
    const codes: number[] = [];
    for (let i = 0; i < 6; i++)
      codes.push((await requestLink(ctx, email(), { ip })).res.statusCode);
    expect(codes).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it("a forged X-Forwarded-For header does not reset the limit", async () => {
    const ip = freshIp();
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await requestLink(ctx, email(), {
        ip,
        headers: { "x-forwarded-for": `203.0.113.${i}`, "x-ordorago-client-ip": `198.51.100.${i}` },
      });
      codes.push(res.res.statusCode);
    }
    expect(codes.at(-1)).toBe(429);
  });

  it("allows 3 links per email address per 15 minutes, whatever the IP", async () => {
    const address = email();
    const codes: number[] = [];
    for (let i = 0; i < 4; i++) codes.push((await requestLink(ctx, address)).res.statusCode);
    expect(codes).toEqual([200, 200, 200, 429]);
  });

  it("counts spelling variants of one address together", async () => {
    const address = email();
    const variants = [address, address.toUpperCase(), `  ${address} `, address];
    const codes: number[] = [];
    for (const v of variants) codes.push((await requestLink(ctx, v)).res.statusCode);
    expect(codes.at(-1)).toBe(429);
  });

  it("one address hitting its limit does not block another address", async () => {
    const blocked = email();
    for (let i = 0; i < 4; i++) await requestLink(ctx, blocked);
    expect((await requestLink(ctx, email())).res.statusCode).toBe(200);
  });

  it("a limited request sends no email", async () => {
    const address = email();
    for (let i = 0; i < 3; i++) await requestLink(ctx, address);
    const { res, link } = await requestLink(ctx, address);
    expect(res.statusCode).toBe(429);
    expect(res.json()).toMatchObject({ code: "rate_limited" });
    expect(link).toBeUndefined();
  });
});
