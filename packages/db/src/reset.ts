// `pnpm db:reset`: wipes the local development database, re-applies every migration and
// seeds a demo owner, organization and branch. Refuses anything that is not a database on
// this computer, and refuses in production.
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { connect } from "./client.ts";
import { runMigrations } from "./migrate.ts";
import { branches, memberships, organizations, qrCodes, user } from "./schema.ts";

/** Sign in as DEV_SEED.ownerEmail after a reset (the link is printed to the API log). */
export const DEV_SEED = {
  ownerEmail: "owner@ordorago.test",
  organization: "Demo restaurant",
  branchSlug: "demo",
  /** The demo branch's customer page: http://localhost:3000/r/demqr234 */
  counterCode: "demqr234",
} as const;

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function assertResettable(url: string, nodeEnv: string | undefined) {
  if (nodeEnv === "production") throw new Error("db:reset never runs in production.");
  const parsed = new URL(url);
  const host = parsed.hostname;
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(`db:reset only resets a local database (got host "${host}").`);
  }
  // The driver lets these query parameters choose the server instead of the host above
  for (const name of ["host", "hostaddr"]) {
    if (parsed.searchParams.has(name)) {
      throw new Error(`db:reset only resets a local database (the URL sets "${name}").`);
    }
  }
}

export async function resetDatabase(url: string, nodeEnv: string | undefined) {
  assertResettable(url, nodeEnv);

  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql.unsafe(`
      drop schema if exists drizzle cascade;
      drop schema public cascade;
      create schema public;
    `);
  } finally {
    await sql.end();
  }

  await runMigrations(url);

  const { db, close } = connect(url, { max: 1 });
  try {
    await db.transaction(async (tx) => {
      const ownerId = randomUUID();
      await tx.insert(user).values({
        id: ownerId,
        name: "Demo owner",
        email: DEV_SEED.ownerEmail,
        emailVerified: true,
      });
      const [org] = (await tx
        .insert(organizations)
        .values({
          name: DEV_SEED.organization,
          country: "LT",
          address: "Pilies g. 12, Vilnius",
          websiteUrl: "https://ordorago.com",
          phone: "+370 600 00000",
          // The demo restaurant is already checked, so tablets and orders work at once
          reviewStatus: "approved",
          submittedAt: new Date(),
          reviewedAt: new Date(),
        })
        .returning()) as [typeof organizations.$inferSelect];
      await tx.insert(memberships).values({ userId: ownerId, orgId: org.id, role: "owner" });
      const [branch] = (await tx
        .insert(branches)
        .values({
          orgId: org.id,
          name: "Demo branch",
          slug: DEV_SEED.branchSlug,
          timezone: "Europe/Vilnius",
          defaultLocale: "lt",
          pickupText: "Atsiimkite prie prekystalio",
          settings: {
            reminderDelaySeconds: 120,
            maxReminders: 2,
            autoCloseHours: 4,
            orderQr: "auto",
            guard: "added",
            place: null,
            counter: "first",
            numberFormat: { kind: "range", min: 1, max: 999 },
            languages: ["lt", "en", "fr"],
          },
        })
        .returning()) as [typeof branches.$inferSelect];
      await tx
        .insert(qrCodes)
        .values({ branchId: branch.id, kind: "counter", shortCode: DEV_SEED.counterCode });
    });
  } finally {
    await close();
  }
}
