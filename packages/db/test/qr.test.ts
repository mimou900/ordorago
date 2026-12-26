import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, inject } from "vitest";
import {
  SHORT_CODE_ALPHABET,
  connect,
  ensureCounterCode,
  findBranchByCode,
  newShortCode,
  type Database,
} from "../src/index.ts";
import { eq, sql } from "drizzle-orm";
import { branches, organizations, qrCodes } from "../src/schema.ts";

let db: Database;
let close: () => Promise<void>;
beforeAll(() => {
  ({ db, close } = connect(inject("databaseUrl")));
});
afterAll(async () => {
  await close();
});

async function makeBranch() {
  const [org] = await db.insert(organizations).values({ name: "Test", country: "LT" }).returning();
  const [branch] = await db
    .insert(branches)
    .values({
      orgId: org?.id ?? "",
      name: "Branch",
      slug: `b-${randomBytes(6).toString("hex")}`,
      timezone: "Europe/Vilnius",
      defaultLocale: "lt",
      pickupText: "Prie prekystalio",
      settings: {
        reminderDelaySeconds: 120,
        maxReminders: 2,
        autoCloseHours: 4,
        orderQr: "staff",
        guard: "open",
        place: null,
        counter: "one",
        numberFormat: { kind: "range", min: 1, max: 999 },
        languages: ["lt"],
      },
    })
    .returning();
  return branch?.id ?? "";
}

describe("short codes", () => {
  it("are 8 characters people can read off a printed stand (no 0/o, 1/l/i)", () => {
    for (let i = 0; i < 200; i += 1) {
      const code = newShortCode();
      expect(code).toMatch(/^[23456789abcdefghjkmnpqrstuvwxyz]{8}$/);
    }
    expect(SHORT_CODE_ALPHABET).not.toMatch(/[01ilo]/);
  });

  it("use every character of the alphabet evenly enough (no modulo bias)", () => {
    const counts = new Map<string, number>();
    for (let i = 0; i < 4000; i += 1) {
      for (const c of newShortCode()) counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    expect(counts.size).toBe(SHORT_CODE_ALPHABET.length);
    const expected = (4000 * 8) / SHORT_CODE_ALPHABET.length;
    for (const n of counts.values()) expect(Math.abs(n - expected) / expected).toBeLessThan(0.2);
  });
});

describe("counter codes", () => {
  it("gives a branch one counter code and returns the same one after", async () => {
    const branchId = await makeBranch();
    const code = await ensureCounterCode(db, branchId);
    expect(await ensureCounterCode(db, branchId)).toBe(code);
  });

  it("gives different branches different codes", async () => {
    const a = await ensureCounterCode(db, await makeBranch());
    const b = await ensureCounterCode(db, await makeBranch());
    expect(a).not.toBe(b);
  });

  it("tries again when a new code is already taken", async () => {
    const taken = await ensureCounterCode(db, await makeBranch());
    const codes = [taken, "abcdefgh"];
    const code = await ensureCounterCode(db, await makeBranch(), () => codes.shift() ?? "zzzzzzzz");
    expect(code).toBe("abcdefgh");
  });

  it("finds the branch by its code, typed in any case, and nothing for an unknown code", async () => {
    const branchId = await makeBranch();
    const code = await ensureCounterCode(db, branchId);
    expect((await findBranchByCode(db, code.toUpperCase()))?.id).toBe(branchId);
    expect(await findBranchByCode(db, "nonexist")).toBeUndefined();
  });
});

describe("migration 0005: counter codes for branches made before them", () => {
  it("gives each branch without one its own valid code, and leaves the others alone", async () => {
    const withCode = await makeBranch();
    const existing = await ensureCounterCode(db, withCode);
    const without = [await makeBranch(), await makeBranch(), await makeBranch()];

    const dir = new URL("../migrations/", import.meta.url);
    const file = readdirSync(dir).find((f) => f.endsWith("_branch_counter_codes.sql")) ?? "";
    await db.execute(sql.raw(readFileSync(new URL(file, dir), "utf8")));

    const codes = [];
    for (const id of without) {
      const rows = await db.select().from(qrCodes).where(eq(qrCodes.branchId, id));
      expect(rows).toHaveLength(1);
      expect(rows[0]?.shortCode).toMatch(/^[23456789abcdefghjkmnpqrstuvwxyz]{8}$/);
      codes.push(rows[0]?.shortCode);
    }
    expect(new Set(codes).size).toBe(3);
    expect(await ensureCounterCode(db, withCode)).toBe(existing);
    expect(await db.select().from(qrCodes).where(eq(qrCodes.branchId, withCode))).toHaveLength(1);
  });
});
