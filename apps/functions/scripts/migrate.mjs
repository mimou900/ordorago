// Applies the migrations a Supabase project does not have yet, through Supabase's own tool:
// no database password is ever on this computer. Each file runs in one transaction with its
// record, which is the one `drizzle-kit migrate` writes.
//   pnpm --filter @ordorago/functions migrate -- --remote=<project ref> [--yes]
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const remote = process.argv.find((a) => /^--remote=[a-z]{20}$/.test(a));
const yes = process.argv.includes("--yes") ? ["--yes"] : [];
if (!remote) {
  console.error("Say which project: --remote=<its 20-letter reference>");
  process.exit(1);
}
const folder = fileURLToPath(new URL("../../../packages/db/migrations/", import.meta.url));
const root = fileURLToPath(new URL("../../../", import.meta.url));

function query(args) {
  const run = spawnSync("npx", ["supabase@3.8.0", "db", "query", remote, ...args], {
    cwd: root,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (run.status !== 0) {
    console.error(run.stderr || run.stdout);
    process.exit(1);
  }
  return run.stdout;
}

const scratch = mkdtempSync(join(tmpdir(), "ordorago-migrate-"));
const file = (name, sql) => {
  const path = join(scratch, name);
  writeFileSync(path, sql);
  return path;
};
try {
  const answer = query([
    "--read-only",
    "--file",
    file(
      "last.sql",
      `select case when to_regclass('drizzle.__drizzle_migrations') is null then 'last=0'
         else (xpath('/row/n/text()', query_to_xml(
           'select ''last='' || coalesce(max(created_at), 0) as n from drizzle.__drizzle_migrations',
           false, true, '')))[1]::text end as answer`,
    ),
  ]);
  const last = Number(/last=(\d+)/.exec(answer)?.[1] ?? Number.NaN);
  if (Number.isNaN(last)) throw new Error("could not read which migrations are applied");

  const { entries } = JSON.parse(readFileSync(join(folder, "meta/_journal.json"), "utf8"));
  const pending = entries.filter((e) => e.when > last);
  const parts = pending.map(({ tag, when }) => {
    const sql = readFileSync(join(folder, `${tag}.sql`), "utf8");
    const hash = createHash("sha256").update(sql).digest("hex");
    return `begin;
create schema if not exists drizzle;
create table if not exists drizzle.__drizzle_migrations (
  id serial primary key, hash text not null, created_at bigint);
${sql.replaceAll("--> statement-breakpoint", "")}
insert into drizzle.__drizzle_migrations (hash, created_at) values ('${hash}', ${when});
commit;`;
  });
  if (parts.length > 0) {
    // In one go: a file that fails leaves the ones before it applied, and stops there
    query([...yes, "--file", file("pending.sql", parts.join("\n"))]);
    console.log(`applied ${pending.map((e) => e.tag).join(", ")}`);
  }
  if (pending.length === 0) console.log("nothing to apply");
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
