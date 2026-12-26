// Entry point for `pnpm --filter @ordorago/db db:migrate:deploy`: migrations without drizzle-kit.
// drizzle-kit writes the migrations; this only applies them (drizzle-orm's migrator records
// them exactly as `drizzle-kit migrate` does), so the production image needs no dev tools.
import { runMigrations } from "../migrate.ts";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

try {
  await runMigrations(url);
  console.log("Migrations up to date.");
} catch (error) {
  console.error(`Migration failed: ${(error as Error).message}`);
  process.exit(1);
}
