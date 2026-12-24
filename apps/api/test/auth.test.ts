import { schema } from "@ordorago/db";
import { eq, sql } from "@ordorago/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCounters } from "../src/counter.ts";
import { signInCodeAnswer } from "../src/app.ts";
import {
  WEB_URL,
  buildTestApp,
  freshIp,
  requestCode,
  sessionCookie,
  signIn,
  verifyCode,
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

/** A code that is not the one sent (same length, digits only). */
const wrong = (code: string) => code.replace(/^./, (d) => String((Number(d) + 1) % 10));

/** Expires only this address's code: other test files share the database. */
const expireCodeFor = (address: string) =>
  ctx.db.execute(
    sql`update verification set expires_at = now() - interval '1 second'
        where identifier = ${`sign-in-otp-${address}`}`,
  );

describe("sign-in code", () => {
  it("emails a 6-digit code and answers without revealing anything else", async () => {
    const { res, code } = await requestCode(ctx, email());
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: true });
    expect(code).toMatch(/^\d{6}$/);
  });

  it("picks the email language from Accept-Language", async () => {
    await requestCode(ctx, email(), { headers: { "accept-language": "lt-LT,lt;q=0.9" } });
    expect(ctx.sent.at(-1)?.locale).toBe("lt");
  });

  it("codes last 10 minutes, and the email says so", async () => {
    const address = email();
    const before = Date.now();
    await requestCode(ctx, address);
    const rows = await ctx.db.execute<{ expires_at: string }>(
      sql`select expires_at from verification where identifier = ${`sign-in-otp-${address}`}`,
    );
    const ttl = new Date(String(rows[0]?.expires_at)).getTime() - before;
    expect(ttl).toBeGreaterThan(9.9 * 60_000);
    expect(ttl).toBeLessThanOrEqual(10 * 60_000 + 2_000);
    expect(ctx.sent.at(-1)?.validMinutes).toBe(10);
  });

  it("the right code signs in with an HttpOnly, SameSite cookie and no token in the body", async () => {
    const address = email();
    const { code } = await requestCode(ctx, address);
    const res = await verifyCode(ctx, address, code as string);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: true });
    const raw = String(res.headers["set-cookie"]);
    expect(raw).toMatch(/session_token=/);
    expect(raw).toMatch(/HttpOnly/i);
    expect(raw).toMatch(/SameSite=Lax/i);
  });

  it("the address is matched whatever its case or spaces", async () => {
    const address = email();
    const { code } = await requestCode(ctx, `  ${address.toUpperCase()} `);
    sessionCookie(await verifyCode(ctx, address, code as string));
  });

  it("without COOKIE_DOMAIN the cookie stays on the API's own host", async () => {
    const address = email();
    const { code } = await requestCode(ctx, address);
    const res = await verifyCode(ctx, address, code as string);
    expect(String(res.headers["set-cookie"])).not.toMatch(/Domain=/i);
  });

  it("with COOKIE_DOMAIN the cookie is shared with the web app's host under that domain", async () => {
    const shared = await buildTestApp({ env: { COOKIE_DOMAIN: "localhost" } });
    try {
      const address = email();
      const { code } = await requestCode(shared, address);
      const raw = String((await verifyCode(shared, address, code as string)).headers["set-cookie"]);
      expect(raw).toMatch(/session_token=[^;]+;[^,]*Domain=localhost/i);
      expect(raw).toMatch(/HttpOnly/i);
    } finally {
      await shared.close();
    }
  });

  it("a code works only once", async () => {
    const address = email();
    const { code } = await requestCode(ctx, address);
    sessionCookie(await verifyCode(ctx, address, code as string));
    const second = await verifyCode(ctx, address, code as string);
    expect(second.statusCode).toBe(400);
    expect(second.json()).toMatchObject({ code: "code_invalid" });
    noSession(second);
  });

  it("a code works only for the address it was sent to", async () => {
    const address = email();
    const { code } = await requestCode(ctx, address);
    const res = await verifyCode(ctx, email(), code as string);
    expect(res.json()).toMatchObject({ code: "code_invalid" });
    noSession(res);
  });

  it("a wrong code is refused and the right one still works afterwards", async () => {
    const address = email();
    const { code } = await requestCode(ctx, address);
    const res = await verifyCode(ctx, address, wrong(code as string));
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: "code_invalid" });
    noSession(res);
    sessionCookie(await verifyCode(ctx, address, code as string));
  });

  it("after 5 wrong tries the code stops working, even the right one", async () => {
    const address = email();
    const { code } = await requestCode(ctx, address);
    const ip = freshIp();
    for (let i = 0; i < 5; i++) await verifyCode(ctx, address, wrong(code as string), { ip });
    const res = await verifyCode(ctx, address, code as string);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: "code_attempts" });
    noSession(res);
    // Still refused on the next try: a new code is needed
    noSession(await verifyCode(ctx, address, code as string));
  });

  it("an expired code does not sign in and says so", async () => {
    const address = email();
    const { code } = await requestCode(ctx, address);
    await expireCodeFor(address);
    const res = await verifyCode(ctx, address, code as string);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: "code_expired" });
    noSession(res);
  });

  it("a new code replaces the previous one", async () => {
    const address = email();
    const first = (await requestCode(ctx, address)).code as string;
    const second = (await requestCode(ctx, address)).code as string;
    if (first !== second) noSession(await verifyCode(ctx, address, first));
    sessionCookie(await verifyCode(ctx, address, second));
  });

  it.each([
    ["letters", "12a456"],
    ["too short", "12345"],
    ["too long", "1234567"],
  ])("refuses a code with %s before reaching Better Auth", async (_case, code) => {
    const res = await verifyCode(ctx, email(), code);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: "invalid_request" });
  });

  it("refuses extra fields (a name, a type, a redirect)", async () => {
    for (const payload of [
      { email: email(), type: "forget-password" },
      { email: email(), callbackURL: "https://evil.example/" },
    ]) {
      const res = await ctx.app.inject({
        method: "POST",
        url: "/v1/auth/sign-in/send-code",
        remoteAddress: freshIp(),
        headers: { origin: WEB_URL, "content-type": "application/json" },
        payload,
      });
      expect(res.statusCode).toBe(400);
    }
    const res = await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/sign-in/verify-code",
      remoteAddress: freshIp(),
      headers: { origin: WEB_URL, "content-type": "application/json" },
      payload: { email: email(), code: "123456", name: "Mallory" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("stores only an HMAC of the code, so a database leak gives no usable codes", async () => {
    const address = email();
    const { code } = await requestCode(ctx, address);
    const rows = await ctx.db
      .select()
      .from(schema.verification)
      .where(eq(schema.verification.identifier, `sign-in-otp-${address}`));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.value).not.toContain(code as string);
    // Not a plain SHA-256 either: that is reversed by trying all million codes
    const { createHash } = await import("node:crypto");
    const plain = createHash("sha256")
      .update(code as string)
      .digest("base64url");
    expect(rows[0]?.value).not.toContain(plain);
  });

  it("refuses sign-in requests from another web origin", async () => {
    const { res, code } = await requestCode(ctx, email(), {
      headers: { origin: "https://evil.example" },
    });
    expect(res.statusCode).toBe(403);
    expect(code).toBeUndefined();
  });

  it.each([
    ["another web origin", { origin: "https://evil.example" }],
    ["no Origin header", { origin: "" }],
  ])("refuses a code sent from %s, and the code still works from the app", async (_c, headers) => {
    const address = email();
    const { code } = await requestCode(ctx, address);
    const res = await verifyCode(ctx, address, code as string, { headers });
    expect(res.statusCode).toBe(403);
    noSession(res);
    sessionCookie(await verifyCode(ctx, address, code as string));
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

  it("creates the user with only the email the owner gave, already verified", async () => {
    const address = email();
    await signIn(ctx, address);
    const [user] = await ctx.db.select().from(schema.user).where(eq(schema.user.email, address));
    expect(user?.emailVerified).toBe(true);
    expect(user?.name).toBe("");
  });
});

describe("signInCodeAnswer", () => {
  it("keeps the session token out of a successful answer", () => {
    expect(signInCodeAnswer(200, { token: "secret", user: {} })).toEqual({
      status: 200,
      body: { status: true },
    });
  });

  it("leaves other errors (rate limits, origin checks) as Better Auth sent them", () => {
    expect(signInCodeAnswer(429, { message: "Too many requests" })).toBeUndefined();
    expect(signInCodeAnswer(403, { code: "INVALID_ORIGIN" })).toBeUndefined();
  });
});

describe("auth surface", () => {
  it.each([
    ["GET", "/v1/auth/list-sessions"],
    ["POST", "/v1/auth/update-user"],
    ["POST", "/v1/auth/revoke-sessions"],
    ["POST", "/v1/auth/delete-user"],
    ["GET", "/v1/auth/ok"],
    // The code plugin's other endpoints and the old magic link
    ["POST", "/v1/auth/email-otp/send-verification-otp"],
    ["POST", "/v1/auth/sign-in/email-otp"],
    ["POST", "/v1/auth/email-otp/check-verification-otp"],
    ["POST", "/v1/auth/email-otp/verify-email"],
    ["POST", "/v1/auth/email-otp/request-password-reset"],
    ["POST", "/v1/auth/forget-password/email-otp"],
    ["POST", "/v1/auth/sign-in/magic-link"],
    ["GET", "/v1/auth/magic-link/verify"],
    ["GET", "/v1/auth/magic-link/confirm"],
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
      url: "/v1/auth/sign-in/send-code",
      remoteAddress: freshIp(),
      headers: { origin: WEB_URL, "content-type": "text/plain" },
      payload: JSON.stringify({ email: address }),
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
      codes.push((await requestCode(ctx, email(), { ip })).res.statusCode);
    expect(codes).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it("a forged X-Forwarded-For header does not reset the limit", async () => {
    const ip = freshIp();
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await requestCode(ctx, email(), {
        ip,
        headers: { "x-forwarded-for": `203.0.113.${i}`, "x-ordorago-client-ip": `198.51.100.${i}` },
      });
      codes.push(res.res.statusCode);
    }
    expect(codes.at(-1)).toBe(429);
  });

  it("allows 3 codes per email address per 15 minutes, whatever the IP", async () => {
    const address = email();
    const codes: number[] = [];
    for (let i = 0; i < 4; i++) codes.push((await requestCode(ctx, address)).res.statusCode);
    expect(codes).toEqual([200, 200, 200, 429]);
  });

  it("counts spelling variants of one address together", async () => {
    const address = email();
    const variants = [address, address.toUpperCase(), `  ${address} `, address];
    const codes: number[] = [];
    for (const v of variants) codes.push((await requestCode(ctx, v)).res.statusCode);
    expect(codes.at(-1)).toBe(429);
  });

  it("one address hitting its limit does not block another address", async () => {
    const blocked = email();
    for (let i = 0; i < 4; i++) await requestCode(ctx, blocked);
    expect((await requestCode(ctx, email())).res.statusCode).toBe(200);
  });

  it("a limited request sends no email", async () => {
    const address = email();
    for (let i = 0; i < 3; i++) await requestCode(ctx, address);
    const { res, code } = await requestCode(ctx, address);
    expect(res.statusCode).toBe(429);
    expect(res.json()).toMatchObject({ code: "rate_limited" });
    expect(code).toBeUndefined();
  });

  it("allows 10 code checks per address and IP per hour; other IPs are not locked out", async () => {
    const address = email();
    const ip = freshIp();
    // Better Auth answers the 6th to 10th itself (5 per minute per IP); they still count here
    for (let i = 0; i < 10; i++) await verifyCode(ctx, address, "000000", { ip });
    const eleventh = await verifyCode(ctx, address, "000000", { ip });
    expect(eleventh.statusCode).toBe(429);
    // Our limiter's answer, not Better Auth's
    expect(eleventh.json()).toMatchObject({ code: "rate_limited" });
    // The owner, from another IP, can still try their code
    expect((await verifyCode(ctx, address, "000000")).statusCode).toBe(400);
  });

  it("allows 30 wrong codes per address per day, whatever the IP", async () => {
    const address = email();
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) {
      statuses.push((await verifyCode(ctx, address, "000000")).statusCode);
    }
    expect(statuses.slice(0, 30).every((s) => s === 400)).toBe(true);
    expect(statuses[30]).toBe(429);
  });

  it("right codes and refused requests do not count as wrong codes", async () => {
    const address = email();
    for (let i = 0; i < 29; i++) await verifyCode(ctx, address, "000000");
    await signIn(ctx, address);
    await signIn(ctx, address);
    // Still one wrong code left today, then the cap
    expect((await verifyCode(ctx, address, "000000")).statusCode).toBe(400);
    expect((await verifyCode(ctx, address, "000000")).statusCode).toBe(429);
  });

  it("parallel wrong codes cannot slip past the daily cap", async () => {
    const address = email();
    const results = await Promise.all(
      Array.from({ length: 40 }, () => verifyCode(ctx, address, "000000")),
    );
    const allowed = results.filter((r) => r.statusCode !== 429).length;
    expect(allowed).toBeLessThanOrEqual(30);
  });

  it("limits survive a restart: they are kept in the database, not in the API's memory", async () => {
    const address = email();
    for (let i = 0; i < 3; i++) await requestCode(ctx, address);
    const before = await ctx.db.select().from(schema.rateLimits);
    // A second app on the same database, as after a restart, goes on counting
    const again = await buildTestApp({ prefix: ctx.prefix });
    try {
      expect((await requestCode(again, address)).res.statusCode).toBe(429);
    } finally {
      await again.close();
    }
    // And the table names nobody: only keyed hashes
    expect(before.length).toBeGreaterThan(0);
    for (const row of before) expect(row.key).toMatch(/^[\w-]{43}$/);
  });

  it("one address asking with made-up emails is stopped before they are counted", async () => {
    const ip = freshIp();
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) {
      statuses.push((await verifyCode(ctx, email(), "000000", { ip })).statusCode);
    }
    expect(statuses.at(-1)).toBe(429);
    // The app's own counts, read with its key
    const counters = createCounters({
      db: ctx.db,
      secret: "test-secret-that-is-long-enough-for-better-auth",
      prefix: ctx.prefix,
    });
    const counted = async (address: string) =>
      (await counters.read(`sign-in-wrong-codes:${address}`)).hits;
    const elsewhere = email();
    await verifyCode(ctx, elsewhere, "000000", { ip: freshIp() });
    expect(await counted(elsewhere)).toBe(1);
    const refused = Array.from({ length: 20 }, () => email());
    const more = await Promise.all(refused.map((a) => verifyCode(ctx, a, "000000", { ip })));
    expect(more.every((r) => r.statusCode === 429)).toBe(true);
    expect(await Promise.all(refused.map(counted))).toEqual(refused.map(() => 0));
  });

  it("tries over the hourly limit do not use up the owner's day", async () => {
    const address = email();
    const ip = freshIp();
    await Promise.all(Array.from({ length: 25 }, () => verifyCode(ctx, address, "000000", { ip })));
    await signIn(ctx, address);
  });

  it("allows 5 code checks per minute per IP", async () => {
    const ip = freshIp();
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++)
      statuses.push((await verifyCode(ctx, email(), "000000", { ip })).statusCode);
    expect(statuses.at(-1)).toBe(429);
  });
});
