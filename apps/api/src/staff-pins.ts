// Staff PINs (Task 17b): a 4-digit PIN unlocks cancelling on a shared tablet and names the
// person. Four digits are only 10,000 values, so two things protect them:
// - a keyed hash (HMAC under a server secret, per branch): a copy of the database alone
//   can't be tried offline, and the same PIN twice in one branch is caught by a unique index;
// - a lockout per device: after 5 wrong PINs in 5 minutes, the device waits 5 minutes.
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

  async function locked(deviceId: string) {
    const failures = Number((await redis.get(failuresKey(deviceId))) ?? 0);
    if (failures < MAX_PIN_FAILURES) return;
    const ttl = await redis.ttl(failuresKey(deviceId));
    throw new ApiError(429, "pin_locked", "Too many wrong PINs. Wait a few minutes.", {
      retryAfterSeconds: ttl > 0 ? ttl : PIN_LOCK_SECONDS,
    });
  }

  return {
    hash,
    async verify(deviceId, branchId, pin) {
      await locked(deviceId);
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
        await redis.del(failuresKey(deviceId));
        return row;
      }
      const failures = await redis.incr(failuresKey(deviceId));
      // The window starts at the first failure; the 5th one locks for the full 5 minutes
      if (failures === 1 || failures >= MAX_PIN_FAILURES) {
        await redis.expire(failuresKey(deviceId), PIN_LOCK_SECONDS);
      }
      if (failures >= MAX_PIN_FAILURES) await locked(deviceId);
      throw new ApiError(403, "pin_wrong", "That PIN isn't right.", {
        attemptsLeft: MAX_PIN_FAILURES - failures,
      });
    },
  };
}
