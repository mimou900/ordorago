// The deploy-time migrator (Fly's release step) must be safe to run on every deploy.
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { describe, expect, inject, it } from "vitest";
import { runMigrations } from "../src/migrate.ts";

describe("runMigrations", () => {
  it("does nothing on an up-to-date database and keeps one record per migration", async () => {
    // global-setup already applied every migration to this database
    const url = inject("databaseUrl");
    const journal = JSON.parse(
      readFileSync(new URL("../migrations/meta/_journal.json", import.meta.url), "utf8"),
    ) as { entries: unknown[] };
    await runMigrations(url);
    await runMigrations(url);
    const sql = postgres(url, { max: 1, onnotice: () => {} });
    try {
      const rows = await sql<{ n: number }[]>`
        select count(*)::int as n from drizzle.__drizzle_migrations`;
      expect(rows[0]?.n).toBe(journal.entries.length);
    } finally {
      await sql.end();
    }
  });
});
