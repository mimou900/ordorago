import { describe, expect, it, vi } from "vitest";
import { parseEnv } from "./env.ts";
import { createMailer, pickEmailLocale, renderMagicLinkEmail } from "./mailer.ts";

describe("pickEmailLocale", () => {
  it.each([
    ["lt-LT,lt;q=0.9,en;q=0.8", "lt"],
    ["fr-FR", "fr"],
    ["de-DE,fr;q=0.7", "fr"],
    ["de-DE", "en"],
    [undefined, "en"],
    ["", "en"],
  ])("%j → %s", (header, expected) => {
    expect(pickEmailLocale(header)).toBe(expected);
  });
});

describe("renderMagicLinkEmail", () => {
  it.each(["en", "fr", "lt"] as const)(
    "includes the link and the expiry in minutes in %s",
    (locale) => {
      const { subject, text } = renderMagicLinkEmail(
        "https://api.example/verify?token=abc",
        locale,
        15,
      );
      expect(subject).toContain("ORDORAGO");
      expect(text).toContain("https://api.example/verify?token=abc");
      expect(text).toContain("15");
      expect(text).not.toMatch(/\b5 min/);
    },
  );
});

describe("createMailer in development", () => {
  it("prints the link to the log instead of emailing it", async () => {
    const warn = vi.fn();
    const env = parseEnv({
      DATABASE_URL: "postgres://u:p@127.0.0.1:5432/db",
      REDIS_URL: "redis://127.0.0.1:6379",
      BETTER_AUTH_SECRET: "a".repeat(43),
      BETTER_AUTH_URL: "http://localhost:4000",
      WEB_URL: "http://localhost:3000",
    });
    const mailer = createMailer(env, { warn } as never);
    await mailer.sendMagicLink({
      to: "owner@example.com",
      url: "http://x/verify",
      locale: "en",
      validMinutes: 15,
    });
    expect(warn).toHaveBeenCalledWith({ magicLink: "http://x/verify" }, expect.any(String));
    // The address is not logged
    expect(JSON.stringify(warn.mock.calls)).not.toContain("owner@example.com");
  });
});
