// Small values that expire by themselves, in the `short_lived` table (decision 66): the QR
// tickets and what each order QR screen shows. An expired row counts as gone at once; the
// worker deletes it within the hour.
import { schema, sql, type Database } from "@ordorago/db";

export interface Stored<T> {
  value: T;
  /** Goes up with every write; pass it to `swap`. */
  version: number;
}

export type ShortLived = ReturnType<typeof createShortLived>;

export function createShortLived(deps: { db: Database; prefix: string }) {
  const { db, prefix } = deps;
  const s = schema.shortLived;
  const full = (key: string) => `${prefix}:${key}`;
  const inSeconds = (seconds: number) => sql`now() + make_interval(secs => ${seconds}::float8)`;
  const alive = (key: string) => sql`${s.key} = ${full(key)} and ${s.expiresAt} > now()`;

  return {
    async get<T>(key: string): Promise<Stored<T> | null> {
      const [row] = await db
        .select({ value: s.value, version: s.version })
        .from(s)
        .where(alive(key));
      return row ? { value: row.value as T, version: row.version } : null;
    },

    /**
     * Writes only if nobody wrote since `seen` was read (null: there was nothing). Returns
     * whether it did.
     */
    async swap(
      key: string,
      seen: Stored<unknown> | null,
      value: object,
      seconds: number,
    ): Promise<boolean> {
      const next = {
        value,
        version: sql`${s.version} + 1`,
        expiresAt: inSeconds(seconds),
      };
      const rows = seen
        ? await db
            .update(s)
            .set(next)
            .where(sql`${alive(key)} and ${s.version} = ${seen.version}`)
            .returning({ key: s.key })
        : await db
            .insert(s)
            .values({ key: full(key), value, expiresAt: inSeconds(seconds) })
            // An expired row is still there until the clean-up: write over it
            .onConflictDoUpdate({
              target: s.key,
              set: next,
              setWhere: sql`${s.expiresAt} <= now()`,
            })
            .returning({ key: s.key });
      return rows.length > 0;
    },

    /** Replaces a value that is still there; a gone one stays gone. */
    async replace(key: string, value: object, seconds: number) {
      await db
        .update(s)
        .set({ value, version: sql`${s.version} + 1`, expiresAt: inSeconds(seconds) })
        .where(alive(key));
    },

    /** A subquery: the live values under `start` whose `field` is `value`. */
    having: (start: string, field: string, value: string) =>
      sql`select 1 from ${s} where starts_with(${s.key}, ${full(start)}) and ${s.expiresAt} > now() and ${s.value}->>${field} = ${value}`,

    /** Reads and removes in one go: of two that ask at the same moment, only one gets it. */
    async take<T>(key: string): Promise<T | null> {
      const [row] = await db.delete(s).where(alive(key)).returning({ value: s.value });
      return row ? (row.value as T) : null;
    },

    /** Removes the value that was read; one written since then stays. */
    async remove(key: string, seen: Stored<unknown>) {
      await db.delete(s).where(sql`${s.key} = ${full(key)} and ${s.version} = ${seen.version}`);
    },
  };
}
