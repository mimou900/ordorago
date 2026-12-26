// Supabase can offer every table over a public web address. Row level security without a policy
// keeps them closed to everyone but the tables' owner, which is how our servers connect.
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";

const sql = postgres(inject("databaseUrl"), { max: 1, onnotice: () => {} });
const role = `outsider_${Date.now()}`;

beforeAll(async () => {
  await sql.unsafe(`create role ${role}; grant usage on schema public to ${role};
    grant select, insert, update, delete on all tables in schema public to ${role}`);
});
afterAll(async () => {
  await sql.unsafe(`drop owned by ${role}; drop role ${role}`);
  await sql.end();
});

describe("tables", () => {
  it("are closed to anyone but their owner, every one of them, with no way around it", async () => {
    const tables = await sql<{ name: string; closed: boolean }[]>`
      select relname as name, relrowsecurity as closed from pg_class
      where relkind in ('r', 'p') and relnamespace = 'public'::regnamespace`;
    expect(tables.length).toBeGreaterThan(20);
    expect(tables.filter((t) => !t.closed).map((t) => t.name)).toEqual([]);
    expect(await sql`select policyname from pg_policies where schemaname = 'public'`).toEqual([]);
  });

  it("show nothing to another role, even one that was given every right on them", async () => {
    await sql`insert into rate_limits (key, hits, resets_at) values (${role}, 1, now())`;
    const seen = await sql.begin(async (tx) => {
      await tx.unsafe(`set local role ${role}`);
      return tx`select count(*)::int as n from rate_limits`;
    });
    expect(seen[0]?.n).toBe(0);
    await sql`delete from rate_limits where key = ${role}`;
  });
});
