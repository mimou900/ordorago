// A counter that always expires: the increment and its expiry go to Redis together (MULTI),
// so a crash between the two can never leave a count, or a lockout, that lasts forever.
// EXPIRE … NX sets the expiry only when the key has none (Redis 7+), so the window starts at
// the first count and later counts don't stretch it.
import type { Redis } from "ioredis";

export async function countUp(redis: Redis, key: string, windowSeconds: number): Promise<number> {
  const results = await redis.multi().incr(key).expire(key, windowSeconds, "NX").exec();
  const [error, value] = results?.[0] ?? [new Error("no reply from Redis"), null];
  if (error) throw error;
  return Number(value);
}
