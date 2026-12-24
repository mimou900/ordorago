// The hourly clean-up of the helper tables (decision 66): only rows past their time go.
import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { connect, purgeExpiredHelpers, schema } from "../src/index.ts";

const { db, close } = connect(inject("databaseUrl"));
const minutes = (n: number) => new Date(Date.now() + n * 60_000);

beforeAll(async () => {
  await db.insert(schema.rateLimits).values([
    { key: "limit-ended", hits: 3, resetsAt: minutes(-1) },
    { key: "limit-open", hits: 3, resetsAt: minutes(5) },
  ]);
  await db.insert(schema.shortLived).values([
    { key: "value-ended", value: {}, expiresAt: minutes(-1) },
    { key: "value-open", value: {}, expiresAt: minutes(5) },
  ]);
  await db.insert(schema.verification).values([
    { id: "code-old", identifier: "a", value: "x", expiresAt: minutes(-61) },
    // Kept a while, so its owner still hears "expired" instead of "wrong code"
    { id: "code-just-expired", identifier: "b", value: "x", expiresAt: minutes(-30) },
    { id: "code-open", identifier: "c", value: "x", expiresAt: minutes(5) },
  ]);
});
afterAll(close);

it("deletes limits, short-lived values and sign-in codes past their time, and nothing else", async () => {
  expect(await purgeExpiredHelpers(db)).toBe(3);
  const limits = await db.select().from(schema.rateLimits);
  const values = await db.select().from(schema.shortLived);
  const codes = await db.select().from(schema.verification);
  expect(limits.map((r) => r.key)).toEqual(["limit-open"]);
  expect(values.map((r) => r.key)).toEqual(["value-open"]);
  expect(codes.map((r) => r.id).sort()).toEqual(["code-just-expired", "code-open"]);
  expect(await purgeExpiredHelpers(db)).toBe(0);
});
