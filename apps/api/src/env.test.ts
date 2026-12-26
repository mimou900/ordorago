import { describe, expect, it } from "vitest";
import { parseEnv } from "./env.ts";

const base = {
  DATABASE_URL: "postgres://u:p@127.0.0.1:5432/db",
  REDIS_URL: "redis://127.0.0.1:6379",
  BETTER_AUTH_SECRET: "a".repeat(43),
  BETTER_AUTH_URL: "http://localhost:4000",
  WEB_URL: "http://localhost:3000",
};

describe("parseEnv", () => {
  it("accepts a development setup without an email key", () => {
    const env = parseEnv(base);
    expect(env).toMatchObject({ NODE_ENV: "development", PORT: 4000, HOST: "127.0.0.1" });
    expect(env.RESEND_API_KEY).toBeUndefined();
    expect(env.TRUST_PROXY).toBe(false);
  });

  it("treats empty values from .env (KEY=) as not set", () => {
    const env = parseEnv({ ...base, RESEND_API_KEY: "", EMAIL_FROM: "", TRUST_PROXY: "" });
    expect(env.RESEND_API_KEY).toBeUndefined();
    expect(env.TRUST_PROXY).toBe(false);
  });

  it("still refuses an empty required value", () => {
    expect(() => parseEnv({ ...base, BETTER_AUTH_SECRET: "" })).toThrow(/BETTER_AUTH_SECRET/);
  });

  it("card payments: both values or none, and a live key needs its own yes", () => {
    const hook = { STRIPE_WEBHOOK_SECRET: "whsec_x" };
    expect(parseEnv({ ...base, ...hook, STRIPE_SECRET_KEY: "sk_test_x" })).toMatchObject(hook);
    expect(() => parseEnv({ ...base, STRIPE_SECRET_KEY: "sk_test_x" })).toThrow(/go together/);
    const live = { ...base, ...hook, STRIPE_SECRET_KEY: "rk_live_x" };
    expect(() => parseEnv(live)).toThrow(/STRIPE_LIVE=true/);
    expect(parseEnv({ ...live, STRIPE_LIVE: "true" }).STRIPE_LIVE).toBe("true");
  });

  it("refuses a short auth secret", () => {
    expect(() => parseEnv({ ...base, BETTER_AUTH_SECRET: "too-short" })).toThrow(
      /BETTER_AUTH_SECRET/,
    );
  });

  it("refuses to start in production without a way to send email", () => {
    expect(() => parseEnv({ ...base, NODE_ENV: "production" })).toThrow(/RESEND_API_KEY/);
  });

  it("an https API without Resend refuses to start even if NODE_ENV was forgotten", () => {
    // Otherwise a production deploy missing NODE_ENV would print live sign-in links to logs
    expect(() =>
      parseEnv({
        ...base,
        BETTER_AUTH_URL: "https://api.ordorago.com",
        WEB_URL: "https://ordorago.com",
      }),
    ).toThrow(/RESEND_API_KEY/);
  });

  it("refuses production URLs that are not https", () => {
    expect(() =>
      parseEnv({ ...base, NODE_ENV: "production", RESEND_API_KEY: "re_x", EMAIL_FROM: "a@b.eu" }),
    ).toThrow(/https/);
  });

  it("accepts a complete production setup", () => {
    const env = parseEnv({
      ...base,
      NODE_ENV: "production",
      BETTER_AUTH_URL: "https://api.ordorago.com",
      WEB_URL: "https://ordorago.com",
      RESEND_API_KEY: "re_x",
      EMAIL_FROM: "ORDORAGO <hello@ordorago.com>",
      TRUST_PROXY: "1",
    });
    expect(env.TRUST_PROXY).toBe(1);
  });

  describe("COOKIE_DOMAIN (one sign-in shared by the web app and the API's subdomain)", () => {
    const staging = {
      ...base,
      BETTER_AUTH_URL: "https://api.staging.ordorago.com",
      WEB_URL: "https://staging.ordorago.com",
      RESEND_API_KEY: "re_x",
      EMAIL_FROM: "a@b.eu",
    };

    it("is off unless set", () => {
      expect(parseEnv(base).COOKIE_DOMAIN).toBeUndefined();
      expect(parseEnv({ ...base, COOKIE_DOMAIN: "" }).COOKIE_DOMAIN).toBeUndefined();
    });

    it("accepts the domain both the web app and the API sit under, in lower case", () => {
      expect(parseEnv({ ...staging, COOKIE_DOMAIN: "Staging.Ordorago.com" }).COOKIE_DOMAIN).toBe(
        "staging.ordorago.com",
      );
    });

    it.each([
      ["a sibling the web app is not under", "api.staging.ordorago.com"],
      // A parent would also send the cookie to every other host under it (www, other
      // environments): the cookie domain is exactly the web app's host
      ["a parent of the web app's host", "ordorago.com"],
      ["a domain neither is under", "example.com"],
      ["a mere suffix of a label", "ging.ordorago.com"],
      ["a public suffix", "com"],
      ["a leading dot", ".staging.ordorago.com"],
      ["a URL", "https://staging.ordorago.com"],
      ["a port", "staging.ordorago.com:443"],
    ])("refuses %s", (_name, domain) => {
      expect(() => parseEnv({ ...staging, COOKIE_DOMAIN: domain })).toThrow(/COOKIE_DOMAIN/);
    });
  });

  it("PUSH_ENCRYPTION_KEY is optional (push off) but must be 32 bytes when set", () => {
    expect(parseEnv(base).PUSH_ENCRYPTION_KEY).toBeUndefined();
    const key = Buffer.alloc(32, 7).toString("base64url");
    expect(parseEnv({ ...base, PUSH_ENCRYPTION_KEY: key }).PUSH_ENCRYPTION_KEY).toBe(key);
    expect(() =>
      parseEnv({ ...base, PUSH_ENCRYPTION_KEY: Buffer.alloc(16).toString("base64url") }),
    ).toThrow(/PUSH_ENCRYPTION_KEY/);
  });

  it("names every missing variable in one error", () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL[\s\S]*REDIS_URL[\s\S]*BETTER_AUTH_SECRET/);
  });

  it("refuses a Redis URL that is not redis:// or rediss://", () => {
    expect(() => parseEnv({ ...base, REDIS_URL: "http://127.0.0.1:6379" })).toThrow(
      /REDIS_URL must be redis:\/\/ or rediss:\/\//,
    );
  });
});
