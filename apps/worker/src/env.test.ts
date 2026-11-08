import { describe, expect, it } from "vitest";
import { parseEnv } from "./env.ts";

const base = {
  DATABASE_URL: "postgres://u:p@127.0.0.1:5432/db",
  REDIS_URL: "redis://127.0.0.1:6379",
};

describe("worker environment", () => {
  it("accepts the local setup and fills defaults", () => {
    expect(parseEnv(base)).toEqual({ ...base, NODE_ENV: "development", OUTBOX_POLL_MS: 500 });
  });

  it("treats an empty value as not set", () => {
    expect(parseEnv({ ...base, OUTBOX_POLL_MS: "" }).OUTBOX_POLL_MS).toBe(500);
  });

  it("names every problem at once", () => {
    expect(() => parseEnv({ REDIS_URL: "http://example.com", OUTBOX_POLL_MS: "5" })).toThrow(
      /DATABASE_URL[\s\S]*REDIS_URL must be redis:\/\/ or rediss:\/\/[\s\S]*OUTBOX_POLL_MS/,
    );
  });
});
