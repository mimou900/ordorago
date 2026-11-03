import { schema } from "@ordorago/db";
import { eq, sql } from "@ordorago/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  API_URL,
  WEB_URL,
  buildTestApp,
  freshIp,
  openLink,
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

describe("magic link sign-in", () => {
  it("emails a link to the verify endpoint and answers without revealing anything else", async () => {
    const { res, link } = await requestLink(ctx, email());
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: true });
    expect(link).toMatch(new RegExp(`^${API_URL}/v1/auth/magic-link/verify\\?token=`));
  });

  it("picks the email language from Accept-Language", async () => {
    await requestLink(ctx, email(), { headers: { "accept-language": "lt-LT,lt;q=0.9" } });
    expect(ctx.sent.at(-1)?.locale).toBe("lt");
  });

  it("opening the link signs in with an HttpOnly, SameSite cookie and redirects to the web app", async () => {
    const { link } = await requestLink(ctx, email());
    const res = await openLink(ctx, link as string);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`${WEB_URL}/owner`);
    const raw = String(res.headers["set-cookie"]);
    expect(raw).toMatch(/session_token=/);
    expect(raw).toMatch(/HttpOnly/i);
    expect(raw).toMatch(/SameSite=Lax/i);
  });

  it("a link works only once", async () => {
    const { link } = await requestLink(ctx, email());
    sessionCookie(await openLink(ctx, link as string));
    const second = await openLink(ctx, link as string);
    expect(String(second.headers["set-cookie"] ?? "")).not.toMatch(/session_token=[^;]/);
    expect(second.headers.location).toMatch(/error=/);
  });

  it("an expired link does not sign in", async () => {
    const address = email();
    const { link } = await requestLink(ctx, address);
    // Expire only this link: other test files share the database and have links pending
    await ctx.db.execute(
      sql`update verification set expires_at = now() - interval '1 second'
          where value like ${`%${address}%`}`,
    );
    const res = await openLink(ctx, link as string);
    expect(String(res.headers["set-cookie"] ?? "")).not.toMatch(/session_token=[^;]/);
    expect(res.headers.location).toMatch(/error=/);
  });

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
});
