// Staff PINs (Task 17b): a 4-digit PIN unlocks cancelling on a shared tablet and names the
// person. Four digits are only 10,000 values, so two things protect them:
// - a keyed hash (HMAC under a server secret, per branch): a copy of the database alone
//   can't be tried offline, and the same PIN twice in one branch is caught by a unique index;
// - a lockout per device: after 5 wrong PINs in 5 minutes, the device waits 5 minutes.
//   Wrong tries are only forgotten with time: a right PIN doesn't wipe them.
import { createHmac } from "node:crypto";
import { and, eq, isNull, schema, type Database } from "@ordorago/db";
import type { Counters } from "./counter.ts";
import { ApiError } from "./errors.ts";

export const PIN = /^\d{4}$/;
export const MAX_PIN_FAILURES = 5;
export const PIN_LOCK_SECONDS = 300;

type StaffPinRow = typeof schema.staffPins.$inferSelect;

export interface StaffPins {
  hash(branchId: string, pin: string): string;
  /** The active PIN holder for this PIN on this branch; throws 403/429 otherwise. */
  verify(deviceId: string, branchId: string, pin: string): Promise<StaffPinRow>;
}

export function createStaffPins(deps: {
  db: Database;
  counters: Counters;
  /** BETTER_AUTH_SECRET: a key is derived from it for this purpose only. */
  secret: string;
}): StaffPins {
  const { db, counters } = deps;
  const key = createHmac("sha256", deps.secret).update("ordorago/staff-pin/v1").digest();
  const hash = (branchId: string, pin: string) =>
    createHmac("sha256", key).update(`${branchId}:${pin}`).digest("base64url");
  const failuresKey = (deviceId: string) => `pin-failures:${deviceId}`;

  const lockMs = PIN_LOCK_SECONDS * 1000;
  const lockedError = (ttl: number) =>
    new ApiError(429, "pin_locked", "Too many wrong PINs. Wait a few minutes.", {
      retryAfterSeconds: ttl > 0 ? ttl : PIN_LOCK_SECONDS,
    });

  return {
    hash,
    async verify(deviceId, branchId, pin) {
      // Each try is counted before the PIN is checked, so tries sent at the same moment
      // can't slip past the limit; a right PIN only takes its own try back
      const counter = failuresKey(deviceId);
      const count = await counters.up(counter, lockMs);
      const tries = count.hits;
      const giveBack = () => counters.down(counter, count);
      if (tries > MAX_PIN_FAILURES) {
        await giveBack();
        throw lockedError(Math.ceil((await counters.read(counter)).msLeft / 1000));
      }
      const [row] = PIN.test(pin)
        ? await db
            .select()
            .from(schema.staffPins)
            .where(
              and(
                eq(schema.staffPins.branchId, branchId),
                eq(schema.staffPins.pinHash, hash(branchId, pin)),
                isNull(schema.staffPins.removedAt),
              ),
            )
        : [];
      if (row) {
        await giveBack();
        return row;
      }
      if (tries >= MAX_PIN_FAILURES) {
        // The 5th wrong PIN locks the device for the full 5 minutes from now
        await counters.hold(counter, lockMs);
        throw lockedError(PIN_LOCK_SECONDS);
      }
      throw new ApiError(403, "pin_wrong", "That PIN isn't right.", {
        attemptsLeft: MAX_PIN_FAILURES - tries,
      });
    },
  };
}
