import { describe, expect, it } from "vitest";
import { databaseUrls, sameSecret, secretSetting } from "../src/edge.ts";

describe("database addresses", () => {
  const direct =
    "postgresql://postgres:p%40ss%2Fw@db.abcdefghijklmnopqrst.supabase.co:5432/postgres";

  it("sends queries through the project's transaction pooler, with the same password", () => {
    const urls = databaseUrls({
      SUPABASE_DB_URL: direct,
      POOLER_HOST: "aws-0-eu.pooler.supabase.com",
    });
    expect(urls.direct).toBe(direct);
    expect(urls.pooled).toBe(
      "postgresql://postgres.abcdefghijklmnopqrst:p%40ss%2Fw@aws-0-eu.pooler.supabase.com:6543/postgres",
    );
  });

  it("uses the one address there is on a computer", () => {
    const local = "postgresql://postgres:postgres@db:5432/postgres";
    expect(databaseUrls({ SUPABASE_DB_URL: local, POOLER_HOST: "x" })).toEqual({
      pooled: local,
      direct: local,
    });
  });

  it("never takes an address it doesn't know, which would have no encryption", () => {
    expect(() =>
      databaseUrls({
        SUPABASE_DB_URL: "postgresql://postgres:s3cret@db.example.com:5432/postgres",
        POOLER_HOST: "x",
      }),
    ).toThrow(/^SUPABASE_DB_URL is not a Supabase project's address$/);
  });

  it("stops when one is missing", () => {
    expect(() => databaseUrls({ SUPABASE_DB_URL: direct })).toThrow(/POOLER_HOST/);
  });
});

describe("secrets", () => {
  it("are compared as a whole", () => {
    expect(sameSecret("abc", "abc")).toBe(true);
    expect(sameSecret("abd", "abc")).toBe(false);
    expect(sameSecret("", "abc")).toBe(false);
    expect(sameSecret(null, "abc")).toBe(false);
  });

  it("must be there and long enough", () => {
    expect(() => secretSetting({}, "JOBS_SECRET")).toThrow(/JOBS_SECRET/);
    expect(() => secretSetting({ JOBS_SECRET: "short" }, "JOBS_SECRET")).toThrow(/32/);
    expect(secretSetting({ JOBS_SECRET: "x".repeat(32) }, "JOBS_SECRET")).toHaveLength(32);
  });
});
