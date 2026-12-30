// `pnpm --filter @ordorago/db db:seed-e2e`: the database for the end-to-end suite against
// the real stack (Task 19). Resets the local database like `db:reset` (same refusals: never
// production, never a database that isn't on this computer), then adds what the tests use
// without signing in: a queue tablet, a counter screen and one staff PIN on the demo branch.
// The keys and PIN below are test values for this local database only.
import { createHash, createHmac } from "node:crypto";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { connect } from "../client.ts";
import { DEV_SEED, resetDatabase } from "../reset.ts";
import { branches, devices, qrCodes, staffPins } from "../schema.ts";

/** Shared with apps/web/e2e-stack/flow.spec.ts. */
export const E2E_SEED = {
  queueKey: "e2eQueueTabletKeyForLocalTestsOnly000000000",
  counterKey: "e2eCounterScreenKeyForLocalTestsOnly0000000",
  orderQrKey: "e2eOrderQrScreenKeyForLocalTestsOnly0000000",
  pin: "4821",
  /** A second location, where customers scan first (decision 91). */
  firstKey: "e2eScanFirstTabletKeyForLocalTestsOnly00000",
  firstCode: "demfr234",
} as const;

const envFile = new URL("../../../../.env", import.meta.url);
if (!process.env.DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);

const url = process.env.DATABASE_URL;
const secret = process.env.BETTER_AUTH_SECRET;
if (!url || !secret) {
  console.error("DATABASE_URL and BETTER_AUTH_SECRET must be set (see .env.example).");
  process.exit(1);
}

/** The same keyed hash as apps/api/src/staff-pins.ts. */
function pinHash(branchId: string, pin: string) {
  const key = createHmac("sha256", secret as string)
    .update("ordorago/staff-pin/v1")
    .digest();
  return createHmac("sha256", key).update(`${branchId}:${pin}`).digest("base64url");
}
const keyHash = (key: string) => createHash("sha256").update(key).digest("hex");

try {
  await resetDatabase(url, process.env.NODE_ENV);
  const { db, close } = connect(url, { max: 1 });
  try {
    const [branch] = await db.select().from(branches).where(eq(branches.slug, DEV_SEED.branchSlug));
    if (!branch) throw new Error("the demo branch is missing after the reset");
    // Locations from before keep typing the numbers (decision 93): the demo one plays such a one
    await db
      .update(branches)
      .set({
        settings: { ...branch.settings, counter: "one", orderQr: "staff", guard: "open" },
      })
      .where(eq(branches.id, branch.id));
    await db.insert(devices).values([
      {
        branchId: branch.id,
        name: "E2E tablet",
        mode: "queue",
        keyHash: keyHash(E2E_SEED.queueKey),
      },
      {
        branchId: branch.id,
        name: "E2E counter",
        mode: "counter",
        keyHash: keyHash(E2E_SEED.counterKey),
      },
      {
        branchId: branch.id,
        name: "E2E order QR",
        mode: "order_qr",
        keyHash: keyHash(E2E_SEED.orderQrKey),
      },
    ]);
    const [first] = await db
      .insert(branches)
      .values({
        orgId: branch.orgId,
        name: "Scan first",
        slug: "scan-first",
        timezone: branch.timezone,
        defaultLocale: "en",
        pickupText: "Collect it at the counter",
        settings: { ...branch.settings, languages: ["en"], counter: "first", orderQr: "auto" },
      })
      .returning();
    if (!first) throw new Error("the scan-first location could not be made");
    await db
      .insert(qrCodes)
      .values({ branchId: first.id, kind: "counter", shortCode: E2E_SEED.firstCode });
    await db.insert(devices).values({
      branchId: first.id,
      name: "E2E scan first",
      mode: "queue",
      keyHash: keyHash(E2E_SEED.firstKey),
    });
    await db.insert(staffPins).values({
      branchId: branch.id,
      displayName: "E2E",
      pinHash: pinHash(branch.id, E2E_SEED.pin),
    });
  } finally {
    await close();
  }
  console.log("Database reset and seeded for the end-to-end suite.");
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
