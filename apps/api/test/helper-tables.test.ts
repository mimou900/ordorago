// The counts and short-lived values that used to live in Redis, on real Postgres: nothing
// slips past when requests arrive together, windows end, and nothing readable is stored.
import { randomBytes } from "node:crypto";
import { connect, purgeExpiredHelpers, schema, sql, type Database } from "@ordorago/db";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createCounters } from "../src/counter.ts";
import { createShortLived } from "../src/short-lived.ts";

let db: Database;
let close: () => Promise<void>;
beforeAll(() => {
  ({ db, close } = connect(inject("databaseUrl")));
});
afterAll(() => close());

const prefix = () => `t-${randomBytes(6).toString("hex")}`;
const counters = (p = prefix(), secret = "a secret for tests") =>
  createCounters({ db, secret, prefix: p });
const store = () => createShortLived({ db, prefix: prefix() });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("counts", () => {
  it("counts tries sent at the same moment, each one once", async () => {
    const c = counters();
    const hits = await Promise.all(
      Array.from({ length: 40 }, async () => (await c.up("k", 60_000)).hits),
    );
    expect(hits.sort((a, b) => a - b)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
  });

  it("starts again when the window ends, and later counts never stretch it", async () => {
    const c = counters();
    const first = await c.up("k", 2_500);
    expect(first.hits).toBe(1);
    await sleep(300);
    const second = await c.up("k", 2_500);
    expect(second.hits).toBe(2);
    expect(second.msLeft).toBeLessThan(first.msLeft);
    await sleep(second.msLeft + 100);
    expect(await c.read("k")).toEqual({ hits: 0, msLeft: 0 });
    expect((await c.up("k", 2_500)).hits).toBe(1);
  });

  it("takes a count back, never below zero, and never into the next window", async () => {
    const c = counters();
    const count = await c.up("k", 60_000);
    await c.down("k", count);
    await c.down("k", count);
    expect((await c.up("k", 60_000)).hits).toBe(1);
    // Counted in a window that ended; two more tries came in the next one
    const old = await c.up("short", 1);
    await sleep(20);
    await c.up("short", 60_000);
    await c.up("short", 60_000);
    await c.down("short", old);
    expect((await c.read("short")).hits).toBe(2);
  });

  it("leaves no row behind once every count is taken back", async () => {
    // Other test files count in the same table: a window this long is only this test's
    const rows = async () =>
      (
        await db
          .select()
          .from(schema.rateLimits)
          .where(sql`resets_at > now() + interval '1 year'`)
      ).length;
    const c = counters();
    const count = await c.up("k", 2 * 365 * 24 * 60 * 60_000);
    expect(await rows()).toBe(1);
    await c.down("k", count);
    expect(await rows()).toBe(0);
  });

  it("refuses from memory once over the limit, and asks again when the window ends", async () => {
    const c = counters();
    for (let i = 1; i <= 3; i += 1) expect((await c.upTo("k", 2_500, 2)).hits).toBe(i);
    for (let i = 0; i < 20; i += 1) expect((await c.upTo("k", 2_500, 2)).hits).toBeGreaterThan(2);
    expect((await c.read("k")).hits).toBe(3);
    await sleep(2_600);
    expect((await c.upTo("k", 2_500, 2)).hits).toBe(1);
  });

  it("a flood on one key leaves the connections free for everyone else", async () => {
    const small = connect(inject("databaseUrl"), { max: 2 });
    try {
      const c = createCounters({ db: small.db, secret: "x", prefix: prefix() });
      let flooding = true;
      const flood = Promise.all(Array.from({ length: 5_000 }, () => c.upTo("k", 60_000, 50))).then(
        () => {
          flooding = false;
        },
      );
      await small.db.execute(sql`select 1`);
      expect(flooding).toBe(true);
      await flood;
      // The first one over the limit is the last that reached the database
      expect((await c.read("k")).hits).toBe(51);
    } finally {
      await small.close();
    }
  });

  it("holds a lockout for its full time from now", async () => {
    const c = counters();
    await c.up("k", 500);
    await c.hold("k", 60_000);
    expect((await c.read("k")).msLeft).toBeGreaterThan(59_000);
    expect((await c.up("k", 500)).hits).toBe(2);
  });

  it("stores no address or email, and another secret gives another key", async () => {
    const p = prefix();
    await counters(p).up("sign-in-code:someone@example.com", 60_000);
    await counters(p, "another secret").up("sign-in-code:someone@example.com", 60_000);
    const keys = (await db.select().from(schema.rateLimits)).map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(key).toMatch(/^[\w-]{43}$/);
  });
});

describe("short-lived values", () => {
  it("of two writers on the same version only one wins", async () => {
    const s = store();
    const first = await Promise.all([
      s.swap("k", null, { n: 1 }, 60),
      s.swap("k", null, { n: 2 }, 60),
    ]);
    expect(first.filter(Boolean)).toHaveLength(1);
    const seen = await s.get("k");
    const second = await Promise.all(
      Array.from({ length: 10 }, (_, n) => s.swap("k", seen, { n }, 60)),
    );
    expect(second.filter(Boolean)).toHaveLength(1);
    expect((await s.get("k"))?.version).toBe(2);
  });

  it("an expired value is gone at once, and its place can be taken", async () => {
    const s = store();
    await s.swap("k", null, { n: 1 }, 0.1);
    const seen = await s.get("k");
    expect(seen?.value).toEqual({ n: 1 });
    await sleep(150);
    expect(await s.get("k")).toBeNull();
    expect(await s.swap("k", seen, { n: 2 }, 60)).toBe(false);
    await s.replace("k", { n: 3 }, 60);
    expect(await s.get("k")).toBeNull();
    expect(await s.swap("k", null, { n: 4 }, 60)).toBe(true);
    expect((await s.get("k"))?.value).toEqual({ n: 4 });
  });

  it("replaces and removes", async () => {
    const s = store();
    await s.swap("k", null, { n: 1 }, 60);
    await s.replace("k", { n: 2 }, 60);
    expect((await s.get("k"))?.value).toEqual({ n: 2 });
    const seen = (await s.get("k")) as NonNullable<Awaited<ReturnType<typeof s.get>>>;
    await s.replace("k", { n: 3 }, 60);
    await s.remove("k", seen); // written since it was read: stays
    const now = await s.get("k");
    expect(now?.value).toEqual({ n: 3 });
    await s.remove("k", now as NonNullable<typeof now>);
    expect(await s.get("k")).toBeNull();
  });
});

describe("the hourly clean-up", () => {
  it("deletes what has ended and keeps what has not", async () => {
    const c = counters();
    const s = store();
    await c.up("open", 60_000);
    await s.swap("open", null, { n: 1 }, 60);
    await c.up("ended", 1);
    await s.swap("ended", null, { n: 1 }, 0.001);
    await sleep(20);
    expect(await purgeExpiredHelpers(db)).toBeGreaterThanOrEqual(2);
    expect((await c.up("open", 60_000)).hits).toBe(2);
    expect(await s.get("open")).not.toBeNull();
    const [left] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.shortLived)
      .where(sql`${schema.shortLived.expiresAt} <= now()`);
    expect(left?.n).toBe(0);
  });

  it("deletes sign-in codes an hour after they expired, not before", async () => {
    const p = prefix();
    const add = (id: string, minutesAgo: number) =>
      db.insert(schema.verification).values({
        id: `${p}-${id}`,
        identifier: `${p}-${id}`,
        value: "x",
        expiresAt: new Date(Date.now() - minutesAgo * 60_000),
      });
    await add("old", 61);
    await add("just-expired", 5);
    await add("open", -5);
    await purgeExpiredHelpers(db);
    const rows = await db
      .select({ id: schema.verification.id })
      .from(schema.verification)
      .where(sql`${schema.verification.id} like ${`${p}-%`}`);
    expect(rows.map((r) => r.id).sort()).toEqual([`${p}-just-expired`, `${p}-open`]);
  });
});
