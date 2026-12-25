import { describe, expect, it, vi } from "vitest";
import { parseEnv } from "./env.ts";
import {
  createMailer,
  oneLine,
  pickEmailLocale,
  renderReviewDecisionEmail,
  renderReviewRequestEmail,
  renderSignInCodeEmail,
} from "./mailer.ts";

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

describe("renderSignInCodeEmail", () => {
  it.each(["en", "fr", "lt"] as const)(
    "puts the code first in the subject and states the expiry in %s",
    (locale) => {
      const { subject, text, html } = renderSignInCodeEmail("042917", locale, 10);
      expect(subject.startsWith("042917")).toBe(true);
      expect(subject).toContain("ORDORAGO");
      expect(text).toContain("042917");
      expect(text).toContain("10");
      expect(html).toContain("042917");
      expect(html).toContain(`lang="${locale}"`);
    },
  );

  it("refuses anything but digits, so nothing unescaped reaches the HTML", () => {
    expect(() => renderSignInCodeEmail("<b>1</b>", "en", 10)).toThrow();
  });
});

describe("createMailer in development", () => {
  it("prints the code to the log instead of emailing it", async () => {
    const warn = vi.fn();
    const env = parseEnv({
      DATABASE_URL: "postgres://u:p@127.0.0.1:5432/db",
      REDIS_URL: "redis://127.0.0.1:6379",
      BETTER_AUTH_SECRET: "a".repeat(43),
      BETTER_AUTH_URL: "http://localhost:4000",
      WEB_URL: "http://localhost:3000",
    });
    const mailer = createMailer(env, { warn } as never);
    await mailer.sendSignInCode({
      to: "owner@example.com",
      code: "123456",
      locale: "en",
      validMinutes: 10,
    });
    expect(warn).toHaveBeenCalledWith({ signInCode: "123456" }, expect.any(String));
    // The address is not logged
    expect(JSON.stringify(warn.mock.calls)).not.toContain("owner@example.com");
  });
});

describe("review emails (decision 49)", () => {
  it.each(["en", "fr", "lt"] as const)(
    "approval in %s names the restaurant and links /owner",
    (locale) => {
      const { subject, text } = renderReviewDecisionEmail({
        to: "owner@example.com",
        locale,
        orgName: "Kepykla",
        approved: true,
        url: "https://ordorago.com/owner",
      });
      expect(subject).toContain("Kepykla");
      expect(text).toContain("https://ordorago.com/owner");
    },
  );

  it("a rejection carries no link, only a way to reply", () => {
    const { text } = renderReviewDecisionEmail({
      to: "owner@example.com",
      locale: "en",
      orgName: "Kepykla",
      approved: false,
      url: "https://ordorago.com/owner",
    });
    expect(text).not.toContain("https://");
  });

  it("keeps owner-typed text on one line, so it can't add headers or lines", () => {
    expect(oneLine("Kepykla\r\nBcc: x@evil.example")).toBe("Kepykla Bcc: x@evil.example");
    const { subject } = renderReviewDecisionEmail({
      to: "owner@example.com",
      locale: "en",
      orgName: "Kepykla\nBcc: x@evil.example",
      approved: true,
      url: "https://ordorago.com/owner",
    });
    expect(subject).not.toMatch(/[\r\n]/);
    const request = renderReviewRequestEmail({
      orgId: "00000000-0000-4000-8000-000000000000",
      name: "Kepykla\nApprove: rm -rf",
      country: "LT",
      address: "Pilies g. 12",
      websiteUrl: "https://kepykla.lt",
      phone: "+370 612 34567",
      companyNumber: null,
      returning: false,
      ownerEmail: "owner@example.com",
    });
    expect(request.subject).not.toMatch(/[\r\n]/);
    expect(request.text).not.toContain("\nApprove: rm");
    expect(request.text).toContain("Company number: none given");
  });
});
