// Staff PINs (Task 17b): a 4-digit PIN unlocks cancelling on a shared tablet and names the
// person. Four digits are only 10,000 values, so two things protect them:
// - a keyed hash (HMAC under a server secret, per branch): a copy of the database alone
//   can't be tried offline, and the same PIN twice in one branch is caught by a unique index;
// - a lockout per device: after 5 wrong PINs in 5 minutes, the device waits 5 minutes.
//   Wrong tries are only forgotten with time: a right PIN doesn't wipe them.
import { createHmac } from "node:crypto";
import { and, eq, isNull, schema, type Database } from "@ordorago/db";
import type { Redis } from "ioredis";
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
  redis: Redis;
  /** BETTER_AUTH_SECRET: a key is derived from it for this purpose only. */
  secret: string;
  /** Redis key prefix (tests use their own). */
  prefix: string;
}): StaffPins {
  const { db, redis, prefix } = deps;
  const key = createHmac("sha256", deps.secret).update("ordorago/staff-pin/v1").digest();
  const hash = (branchId: string, pin: string) =>
    createHmac("sha256", key).update(`${branchId}:${pin}`).digest("base64url");
  const failuresKey = (deviceId: string) => `${prefix}:pin-failures:${deviceId}`;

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
      // Never leaves a key without its expiry behind (it could have expired meanwhile)
      const giveBack = async () => {
        if ((await redis.decr(counter)) <= 0) await redis.del(counter);
      };
      const tries = await redis.incr(counter);
      if (tries === 1) await redis.expire(counter, PIN_LOCK_SECONDS);
      if (tries > MAX_PIN_FAILURES) {
        await giveBack();
        throw lockedError(await redis.ttl(counter));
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
        await redis.expire(counter, PIN_LOCK_SECONDS);
        throw lockedError(PIN_LOCK_SECONDS);
      }
      throw new ApiError(403, "pin_wrong", "That PIN isn't right.", {
        attemptsLeft: MAX_PIN_FAILURES - tries,
      });
    },
  };
}
