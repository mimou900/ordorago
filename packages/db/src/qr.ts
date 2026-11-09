// Short codes for QR stands: /r/{code} leads a customer to the branch page. They are public
// (printed on the counter), so they only need to be unique and easy to read off a stand.
import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Database } from "./client.ts";
import { branches, qrCodes } from "./schema.ts";

/** Digits and lower-case letters without the look-alikes 0/o and 1/l/i. */
export const SHORT_CODE_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
const CODE_LENGTH = 8;
// Largest multiple of the alphabet size below 256: bytes above it are skipped (no bias)
const LIMIT = 256 - (256 % SHORT_CODE_ALPHABET.length);

export function newShortCode(): string {
  let code = "";
  while (code.length < CODE_LENGTH) {
    for (const byte of randomBytes(CODE_LENGTH)) {
      if (byte < LIMIT && code.length < CODE_LENGTH) {
        code += SHORT_CODE_ALPHABET[byte % SHORT_CODE_ALPHABET.length];
      }
    }
  }
  return code;
}

type Executor = Pick<Database, "select" | "insert">;

/** The branch's counter-stand code, created on first use. Retries if a new code is taken. */
export async function ensureCounterCode(
  db: Executor,
  branchId: string,
  generate: () => string = newShortCode,
): Promise<string> {
  for (;;) {
    const [existing] = await db
      .select({ code: qrCodes.shortCode })
      .from(qrCodes)
      .where(and(eq(qrCodes.branchId, branchId), eq(qrCodes.kind, "counter")))
      .orderBy(qrCodes.createdAt)
      .limit(1);
    if (existing) return existing.code;
    const [inserted] = await db
      .insert(qrCodes)
      .values({ branchId, kind: "counter", shortCode: generate() })
      .onConflictDoNothing({ target: qrCodes.shortCode })
      .returning({ code: qrCodes.shortCode });
    if (inserted) return inserted.code;
  }
}

/** The branch a QR code leads to. Codes are matched in lower case. */
export async function findBranchByCode(db: Pick<Database, "select">, code: string) {
  const [row] = await db
    .select({ branch: branches })
    .from(qrCodes)
    .innerJoin(branches, eq(branches.id, qrCodes.branchId))
    .where(eq(qrCodes.shortCode, code.toLowerCase()))
    .limit(1);
  return row?.branch;
}
