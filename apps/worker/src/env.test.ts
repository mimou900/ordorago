import { generateKeyPairSync } from "node:crypto";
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
      REVIEW_BRANCH_IDS: [],
      push: null,
      apns: null,
    });
  });

  describe("the App Store review counter (decision 51)", () => {
    const a = "0b9e6f3e-2c1d-4a4e-9f61-3d2a1b0c9e8f";
    const b = "5f2c7d1a-8b3e-4c6d-a1f2-9e8d7c6b5a40";

    it("reads branch IDs, comma-separated, with spaces", () => {
      expect(parseEnv({ ...base, REVIEW_BRANCH_IDS: ` ${a}, ${b} ,` }).REVIEW_BRANCH_IDS).toEqual([
        a,
        b,
      ]);
    });

    it("refuses anything that is not a branch ID", () => {
      expect(() => parseEnv({ ...base, REVIEW_BRANCH_IDS: `${a},demo-branch` })).toThrow(
        /REVIEW_BRANCH_IDS/,
      );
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

  describe("APNs for the App Clip (Task 20a)", () => {
    const push = {
      PUSH_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64url"),
      VAPID_PUBLIC_KEY: `B${"x".repeat(86)}`,
      VAPID_PRIVATE_KEY: "y".repeat(43),
      VAPID_SUBJECT: "mailto:alerts@example.com",
    };
    const pem = generateKeyPairSync("ec", { namedCurve: "P-256" })
      .privateKey.export({ type: "pkcs8", format: "pem" })
      .toString();
    const apns = {
      APNS_KEY_ID: "ABC123DEFG",
      APNS_TEAM_ID: "ZDUL8RVQSJ",
      // The .p8 file, base64 on one line so it fits in a .env file and a Fly secret
      APNS_PRIVATE_KEY: Buffer.from(pem).toString("base64"),
    };

    it("is off when none of its settings are there", () => {
      expect(parseEnv({ ...base, ...push }).apns).toBeNull();
    });

    it("is on with the key, team and .p8, for the App Clip and the full app on Apple's production service", () => {
      expect(parseEnv({ ...base, ...push, ...apns }).apns).toEqual({
        keyId: "ABC123DEFG",
        teamId: "ZDUL8RVQSJ",
        privateKey: pem,
        topic: "com.ordorago.app.Clip",
        appTopic: "com.ordorago.app",
        url: "https://api.push.apple.com",
      });
    });

    it("takes the sandbox service when asked", () => {
      const env = parseEnv({
        ...base,
        ...push,
        ...apns,
        APNS_URL: "https://api.sandbox.push.apple.com",
      });
      expect(env.apns?.url).toBe("https://api.sandbox.push.apple.com");
    });

    it("refuses a half setup, a bad ID, a key that isn't a P-256 key, or another host", () => {
      expect(() => parseEnv({ ...base, ...push, APNS_KEY_ID: "ABC123DEFG" })).toThrow(/APNs/);
      expect(() => parseEnv({ ...base, ...push, ...apns, APNS_KEY_ID: "abc" })).toThrow(
        /APNS_KEY_ID/,
      );
      const rsa = generateKeyPairSync("rsa", { modulusLength: 1024 })
        .privateKey.export({ type: "pkcs8", format: "pem" })
        .toString();
      expect(() =>
        parseEnv({
          ...base,
          ...push,
          ...apns,
          APNS_PRIVATE_KEY: Buffer.from(rsa).toString("base64"),
        }),
      ).toThrow(/APNS_PRIVATE_KEY/);
      expect(() => parseEnv({ ...base, ...push, ...apns, APNS_PRIVATE_KEY: "bm9wZQ" })).toThrow(
        /APNS_PRIVATE_KEY/,
      );
      expect(() =>
        parseEnv({ ...base, ...push, ...apns, APNS_URL: "https://example.com" }),
      ).toThrow(/APNS_URL/);
      // It goes into a request header: a bundle ID only (security review note)
      expect(() =>
        parseEnv({ ...base, ...push, ...apns, APNS_TOPIC: "com.ordorago\r\nx: y" }),
      ).toThrow(/APNS_TOPIC/);
    });

    it("needs web push's encryption key, which sealed the App Clip tokens", () => {
      expect(() => parseEnv({ ...base, ...apns })).toThrow(/PUSH_ENCRYPTION_KEY/);
    });
  });

  it("names every problem at once", () => {
    expect(() => parseEnv({ REDIS_URL: "http://example.com", OUTBOX_POLL_MS: "5" })).toThrow(
      /DATABASE_URL[\s\S]*REDIS_URL must be redis:\/\/ or rediss:\/\/[\s\S]*OUTBOX_POLL_MS/,
    );
  });
});
