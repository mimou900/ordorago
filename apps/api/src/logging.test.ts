import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { loggerOptions, redactUrl } from "./logging.ts";

describe("redactUrl", () => {
  it.each([
    [
      "/v1/auth/magic-link/confirm?token=abc123&callbackURL=x",
      "/v1/auth/magic-link/confirm?token=[redacted]&callbackURL=x",
    ],
    [
      "/v1/auth/magic-link/confirm?callbackURL=x&token=abc",
      "/v1/auth/magic-link/confirm?callbackURL=x&token=[redacted]",
    ],
    ["/x?TOKEN=abc", "/x?TOKEN=[redacted]"],
    ["/v1/branches", "/v1/branches"],
    ["/x?tokenish=1", "/x?tokenish=1"],
    // The customer's order token travels in the path of the public order endpoints
    ["/v1/public/orders/AbCdEfGhIjKlMnOpQrStUv", "/v1/public/orders/[redacted]"],
    [
      "/v1/public/orders/AbCdEfGhIjKlMnOpQrStUv/acknowledge",
      "/v1/public/orders/[redacted]/acknowledge",
    ],
    ["/v1/public/orders/AbCdEfGhIjKlMnOpQrStUv/stream", "/v1/public/orders/[redacted]/stream"],
    ["/v1/public/orders/AbCd?x=1", "/v1/public/orders/[redacted]?x=1"],
    ["/v1/public/scans/23456789abcd", "/v1/public/scans/[redacted]"],
    ["/v1/orders/0f9c/ready", "/v1/orders/0f9c/ready"],
    // Invitation links (Task 18c), in the API's paths and in a sign-in link's callbackURL
    [
      "/v1/public/invitations/kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk",
      "/v1/public/invitations/[redacted]",
    ],
    [
      "/v1/invitations/kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk/accept",
      "/v1/invitations/[redacted]/accept",
    ],
    [
      "/v1/auth/magic-link/confirm?callbackURL=http%3A%2F%2Fweb%2Finvite%2Fkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk",
      "/v1/auth/magic-link/confirm?callbackURL=http%3A%2F%2Fweb%2Finvite%2F[redacted]",
    ],
    ["/v1/invitations/0f9c-uuid/cancel", "/v1/invitations/0f9c-uuid/cancel"],
  ])("%s", (url, expected) => {
    expect(redactUrl(url)).toBe(expected);
  });
});

describe("loggerOptions", () => {
  it("never writes a magic-link token, a cookie or an authorization header to the log", async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _enc, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const { default: Fastify } = await import("fastify");
    const app = Fastify({ logger: { ...loggerOptions("info"), stream } });
    app.get("/v1/auth/magic-link/confirm", async () => "ok");
    await app.inject({
      method: "GET",
      url: "/v1/auth/magic-link/confirm?token=SECRET-TOKEN&callbackURL=x",
      headers: {
        cookie: "better-auth.session_token=SECRET-COOKIE",
        authorization: "Bearer SECRET-AUTH",
      },
    });
    await app.close();
    const log = lines.join("");
    expect(log).toContain("/v1/auth/magic-link/confirm?token=[redacted]");
    expect(log).not.toContain("SECRET-TOKEN");
    expect(log).not.toContain("SECRET-COOKIE");
    expect(log).not.toContain("SECRET-AUTH");
  });
});
