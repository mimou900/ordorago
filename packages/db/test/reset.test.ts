import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { connect } from "../src/client.ts";
import { DEV_SEED, assertResettable, resetDatabase } from "../src/reset.ts";
import { branches, memberships, organizations, qrCodes, user } from "../src/schema.ts";

// Its own throwaway database, so wiping it cannot disturb the other test file
let url: string;
let admin: postgres.Sql;
let name: string;

beforeAll(async () => {
  const base = new URL(inject("databaseUrl"));
  admin = postgres(base.toString(), { max: 1, onnotice: () => {} });
  name = `ordorago_reset_${randomBytes(6).toString("hex")}`;
  await admin.unsafe(`create database ${name}`);
  base.pathname = `/${name}`;
  url = base.toString();
});

afterAll(async () => {
  await admin.unsafe(`drop database if exists ${name} with (force)`);
  await admin.end();
});

describe("assertResettable", () => {
  it.each([
    "postgres://u:p@127.0.0.1:5432/ordorago",
    "postgres://u:p@localhost/ordorago",
    "postgres://u:p@[::1]:5432/ordorago",
  ])("allows a local database: %s", (target) => {
    expect(() => assertResettable(target, "development")).not.toThrow();
  });

  it.each([
    "postgres://u:p@db.ordorago.com:5432/ordorago",
    "postgres://u:p@ep-cool-name.eu-central-1.aws.neon.tech/neondb",
    "postgres://u:p@10.0.0.5/ordorago",
    // A local host name with the real server chosen in the query
    "postgres://u:p@localhost/ordorago?host=db.ordorago.com",
    "postgres://u:p@127.0.0.1/ordorago?sslmode=require&hostaddr=10.0.0.5",
  ])("refuses anything that is not on this computer: %s", (target) => {
    expect(() => assertResettable(target, "development")).toThrow(/only resets a local database/);
  });

  it("refuses in production even on localhost", () => {
    expect(() => assertResettable("postgres://u:p@127.0.0.1/ordorago", "production")).toThrow(
      /production/,
    );
  });
});

describe("resetDatabase", () => {
  it("wipes everything, re-applies every migration and seeds the demo data", async () => {
    await resetDatabase(url, "development");
    const { db, close } = connect(url);
    try {
      // Leftover test data, like the "Dev Kepykla" from manual testing
      await db.insert(organizations).values({ name: "Dev Kepykla", country: "LT" });

      await resetDatabase(url, "development");

      const orgs = await db.select().from(organizations);
      expect(orgs.map((o) => o.name)).toEqual([DEV_SEED.organization]);
      // The demo restaurant is approved, so tablets and orders work straight away
      expect(orgs[0]?.reviewStatus).toBe("approved");
      const [owner] = await db.select().from(user);
      expect(owner?.email).toBe(DEV_SEED.ownerEmail);
      const [branch] = await db.select().from(branches);
      expect(branch).toMatchObject({ slug: DEV_SEED.branchSlug, orgId: orgs[0]?.id });
      expect(await db.select().from(qrCodes)).toEqual([
        expect.objectContaining({
          branchId: branch?.id,
          kind: "counter",
          shortCode: DEV_SEED.counterCode,
        }),
      ]);
      expect(await db.select().from(memberships)).toEqual([
        expect.objectContaining({ userId: owner?.id, orgId: orgs[0]?.id, role: "owner" }),
      ]);

      // Migrations were applied again from zero, including the append-only trigger
      const applied = await admin.unsafe(
        `select count(*)::int as n from pg_trigger t join pg_class c on c.oid = t.tgrelid
         where c.relname = 'order_events' and not t.tgisinternal`,
      );
      expect(applied).toEqual([{ n: 1 }]);
    } finally {
      await close();
    }
  });

  it("refuses before touching anything when the target is not local", async () => {
    await expect(
      resetDatabase("postgres://u:p@db.ordorago.com:5432/ordorago", "development"),
    ).rejects.toThrow(/only resets a local database/);
  });
});
