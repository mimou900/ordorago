// Counts of how often someone tried something, in the `rate_limits` table (decision 66), so a
// restart or a second API instance never hands out a fresh budget. Counting and setting the
// end of the window are one statement: tries sent at the same moment are all counted, and no
// count, or lockout, can last forever. Keys are hashed: they name addresses and emails.
import { createHmac } from "node:crypto";
import type {
  FastifyRateLimitOptions,
  FastifyRateLimitStore,
  FastifyRateLimitStoreCtor,
} from "@fastify/rate-limit";
import { schema, sql, type Database } from "@ordorago/db";

export interface Count {
  hits: number;
  /** Until the window ends and the count starts again. */
  msLeft: number;
  /** Which window was counted in, so a count is only ever taken back from its own. */
  window: string;
}

/** Callers over their limit remembered at once; beyond that the oldest is asked again. */
const MAX_REFUSED = 10_000;

export type Counters = ReturnType<typeof createCounters>;

export function createCounters(deps: {
  db: Database;
  /** BETTER_AUTH_SECRET: a key is derived from it for this purpose only. */
  secret: string;
  /** Keeps the counts of one app apart (tests use their own). */
  prefix: string;
}) {
  const { db, prefix } = deps;
  const c = schema.rateLimits;
  const hashKey = createHmac("sha256", deps.secret).update("ordorago/rate-limit/v1").digest();
  const hashed = (key: string) =>
    createHmac("sha256", hashKey).update(`${prefix}:${key}`).digest("base64url");
  const inMs = (ms: number) => sql`now() + make_interval(secs => ${ms / 1000}::float8)`;
  const msLeft = sql<number>`greatest(0, ceil(extract(epoch from ${c.resetsAt} - now()) * 1000))::float8`;

  const window = sql<string>`${c.resetsAt}::text`;
  /** One statement per key at a time: a flood on one key waits here, not on the connections. */
  const queues = new Map<string, Promise<unknown>>();
  /** Keys over their limit until their window ends: refused without asking the database. */
  const refused = new Map<string, { hits: number; until: number }>();

  function inTurn<T>(key: string, task: () => Promise<T>): Promise<T> {
    const before = queues.get(key) ?? Promise.resolve();
    const mine = before.then(task, task);
    const settled = mine.then(
      () => undefined,
      () => undefined,
    );
    queues.set(key, settled);
    void settled.then(() => {
      if (queues.get(key) === settled) queues.delete(key);
    });
    return mine;
  }

  /** Counts one more. The window starts at the first count; later ones don't stretch it. */
  async function count(key: string, windowMs: number): Promise<Count> {
    const [row] = await db
      .insert(c)
      .values({ key: hashed(key), hits: 1, resetsAt: inMs(windowMs) })
      .onConflictDoUpdate({
        target: c.key,
        set: {
          hits: sql`case when ${c.resetsAt} <= now() then 1 else ${c.hits} + 1 end`,
          resetsAt: sql`case when ${c.resetsAt} <= now() then excluded.resets_at else ${c.resetsAt} end`,
        },
      })
      .returning({ hits: c.hits, msLeft, window });
    if (!row) throw new Error("the count was not saved");
    return row;
  }
  const up = (key: string, windowMs: number) => inTurn(key, () => count(key, windowMs));

  return {
    up,
    /** A key as it is stored: nobody can read an address or an email out of it. */
    hashed,

    /**
     * The same for a plain limit that is never taken back: once a key is over `max`, further
     * tries are refused from memory until the window ends.
     */
    async upTo(
      key: string,
      windowMs: number,
      max: number,
    ): Promise<{ hits: number; msLeft: number }> {
      const known = () => {
        const over = refused.get(key);
        const left = (over?.until ?? 0) - Date.now();
        if (over && left > 0) return { hits: over.hits, msLeft: left };
        refused.delete(key);
        return null;
      };
      return (
        known() ??
        // Asked again when its turn comes: the tries before it may have reached the limit
        inTurn(key, async () => {
          const over = known();
          if (over) return over;
          const now = await count(key, windowMs);
          if (now.hits > max) {
            refused.set(key, { hits: now.hits, until: Date.now() + now.msLeft });
            const oldest = refused.keys().next().value;
            if (refused.size > MAX_REFUSED && oldest !== undefined) refused.delete(oldest);
          }
          return now;
        })
      );
    },

    /** Takes back a count from `up`, unless its window has ended. Nothing left, no row. */
    async down(key: string, count: Count) {
      const id = hashed(key);
      const [row] = await db
        .update(c)
        .set({ hits: sql`${c.hits} - 1` })
        .where(
          sql`${c.key} = ${id} and ${c.hits} > 0 and ${c.resetsAt} = ${count.window}::timestamptz`,
        )
        .returning({ hits: c.hits });
      if (row?.hits === 0) await db.delete(c).where(sql`${c.key} = ${id} and ${c.hits} <= 0`);
    },

    /** Starts the window's wait again from now, with the count as it is. */
    async hold(key: string, windowMs: number) {
      await db
        .update(c)
        .set({ resetsAt: inMs(windowMs) })
        .where(sql`${c.key} = ${hashed(key)}`);
    },

    /** The count as it is now, without adding to it; 0 when there is none. */
    async read(key: string): Promise<{ hits: number; msLeft: number }> {
      const [row] = await db
        .select({ hits: c.hits, msLeft })
        .from(c)
        .where(sql`${c.key} = ${hashed(key)} and ${c.resetsAt} > now()`);
      return row ?? { hits: 0, msLeft: 0 };
    },
  };
}

/** Where @fastify/rate-limit keeps its counts: per route (or group of routes) and caller. */
export function rateLimitStore(counters: Counters): FastifyRateLimitStoreCtor {
  return class Store implements FastifyRateLimitStore {
    readonly #scope: string;
    constructor(_options: FastifyRateLimitOptions, scope = "rate-limit:") {
      this.#scope = scope;
    }
    incr(
      key: string,
      callback: (error: Error | null, result?: { current: number; ttl: number }) => void,
      timeWindow: number,
      max: number,
    ) {
      counters.upTo(`${this.#scope}${key}`, timeWindow, max).then(
        ({ hits, msLeft }) => callback(null, { current: hits, ttl: msLeft }),
        (error: unknown) => callback(error instanceof Error ? error : new Error(String(error))),
      );
    }
    child(route: Parameters<FastifyRateLimitStore["child"]>[0]) {
      const { routeInfo, groupId } = route as unknown as {
        routeInfo: { method: string; url: string };
        groupId?: string;
      };
      const { method, url } = routeInfo;
      return new Store({}, `rate-limit:${groupId ?? `${method}${url}`}-`);
    }
  };
}
