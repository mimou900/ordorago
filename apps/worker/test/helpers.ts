import { randomBytes } from "node:crypto";
import { connect, eq, insertOrder, schema, type Database } from "@ordorago/db";
import type { Actor } from "@ordorago/shared/orders";
import { Redis } from "ioredis";
import { inject } from "vitest";

export const staff: Actor = { kind: "staff", userId: "staff-1" };
export const system: Actor = { kind: "system" };

/** The single value a test expects to exist; fails the test clearly if it does not. */
export function only<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`expected ${what}`);
  return value;
}

export function openDb() {
  return connect(inject("databaseUrl"), { max: 5 });
}

/** A Redis connection for live updates, and a key prefix no other test file uses. */
export function openRedis() {
  const redis = new Redis(inject("redisUrl"), { maxRetriesPerRequest: null });
  return { redis, prefix: `test-${randomBytes(6).toString("hex")}` };
}

export async function makeBranch(db: Database) {
  const [org] = await db
    .insert(schema.organizations)
    .values({ name: "Test", country: "LT", reviewStatus: "approved" })
    .returning();
  const [branch] = await db
    .insert(schema.branches)
    .values({
      orgId: only(org, "an organization").id,
      name: "Branch",
      slug: `b-${randomBytes(6).toString("hex")}`,
      timezone: "Europe/Vilnius",
      defaultLocale: "lt",
      pickupText: "Prie prekystalio",
      settings: {
        reminderDelaySeconds: 120,
        maxReminders: 2,
        autoCloseHours: 4,
        numberFormat: { kind: "range", min: 1, max: 999 },
        languages: ["lt"],
        orderQr: "staff",
        guard: "open",
        place: null,
        counter: "one",
      },
    })
    .returning();
  return only(branch, "a branch").id;
}

/** One job by its key; undefined when there is none. */
export const jobRow = async (db: Database, key: string) =>
  (await db.select().from(schema.jobs).where(eq(schema.jobs.key, key)))[0];

/** The test files share one database and run one after another. */
export const clearJobs = async (db: Database) => {
  await db.delete(schema.jobs);
};

let counter = 0;
export async function newOrder(db: Database, branchId?: string) {
  counter += 1;
  const { order } = await insertOrder(db, {
    branchId: branchId ?? (await makeBranch(db)),
    number: String(counter).padStart(3, "0"),
    serviceDate: "2026-11-04",
    source: "customer",
    actor: { kind: "customer" },
    now: new Date(),
  });
  return order;
}

export const orderRow = async (db: Database, id: string) =>
  only((await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0], "the order");

export const eventsFor = (db: Database, id: string) =>
  db
    .select()
    .from(schema.orderEvents)
    .where(eq(schema.orderEvents.orderId, id))
    .orderBy(schema.orderEvents.id);

export const outboxFor = (db: Database, id: string) =>
  db.select().from(schema.outbox).where(eq(schema.outbox.orderId, id)).orderBy(schema.outbox.id);

/** Polls until `check` passes or `timeoutMs` runs out; returns whether it passed. */
export async function waitFor(check: () => Promise<boolean>, timeoutMs = 8_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await check()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return check();
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
