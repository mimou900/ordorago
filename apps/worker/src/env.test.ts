import { describe, expect, it } from "vitest";
import { parseEnv } from "./env.ts";

const base = {
  DATABASE_URL: "postgres://u:p@127.0.0.1:5432/db",
  REDIS_URL: "redis://127.0.0.1:6379",
};

describe("worker environment", () => {
  it("accepts the local setup and fills defaults", () => {
    expect(parseEnv(base)).toEqual({
      ...base,
      NODE_ENV: "development",
      OUTBOX_POLL_MS: 500,
      push: null,
    });
  });

  it("treats an empty value as not set", () => {
    expect(parseEnv({ ...base, OUTBOX_POLL_MS: "" }).OUTBOX_POLL_MS).toBe(500);
  });

  describe("web push (Task 15)", () => {
    const push = {
      PUSH_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64url"),
      VAPID_PUBLIC_KEY: `B${"x".repeat(86)}`,
      VAPID_PRIVATE_KEY: "y".repeat(43),
      VAPID_SUBJECT: "mailto:alerts@example.com",
    };

    it("is off when none of its settings are there", () => {
      expect(parseEnv(base).push).toBeNull();
    });

    it("is on when all four are there", () => {
      expect(parseEnv({ ...base, ...push }).push).toEqual({
        encryptionKey: push.PUSH_ENCRYPTION_KEY,
        vapid: {
          publicKey: push.VAPID_PUBLIC_KEY,
          privateKey: push.VAPID_PRIVATE_KEY,
          subject: push.VAPID_SUBJECT,
        },
      });
    });

    it("refuses a half setup instead of starting without push", () => {
      expect(() => parseEnv({ ...base, PUSH_ENCRYPTION_KEY: push.PUSH_ENCRYPTION_KEY })).toThrow(
        /VAPID/,
      );
    });

    it("refuses a bad key or subject", () => {
      expect(() => parseEnv({ ...base, ...push, PUSH_ENCRYPTION_KEY: "short" })).toThrow(
        /PUSH_ENCRYPTION_KEY/,
      );
      expect(() => parseEnv({ ...base, ...push, VAPID_SUBJECT: "alerts@example.com" })).toThrow(
        /VAPID_SUBJECT/,
      );
    });
  });

  it("names every problem at once", () => {
    expect(() => parseEnv({ REDIS_URL: "http://example.com", OUTBOX_POLL_MS: "5" })).toThrow(
      /DATABASE_URL[\s\S]*REDIS_URL must be redis:\/\/ or rediss:\/\/[\s\S]*OUTBOX_POLL_MS/,
    );
  });
});
