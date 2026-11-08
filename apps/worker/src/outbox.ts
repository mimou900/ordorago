// The outbox reader (CLAUDE.md rule 2): the only path from a state change to the outside
// world. Each row is handled inside the transaction that marks it processed, so a crash
// before the commit leaves it unprocessed and it is handled again: delivery is at least
// once, and every handler must be idempotent (deterministic job ids, idempotent publishes).
//
// Order: rows of one order are handled one after the other, oldest first (a READY never
// overtakes its recall). Rows of different orders go in parallel across workers.
import { schema, sql, type Database } from "@ordorago/db";
import { describeError, type Logger } from "./log.ts";

export type OutboxRow = typeof schema.outbox.$inferSelect;
export type Dispatch = (row: OutboxRow) => Promise<void>;

/** In-memory retry schedule for rows whose handler failed: row id → earliest next try. */
export class Backoff {
  readonly #next = new Map<number, number>();
  readonly #baseMs: number;
  readonly #maxMs: number;
  constructor(baseMs = 1_000, maxMs = 5 * 60_000) {
    this.#baseMs = baseMs;
    this.#maxMs = maxMs;
  }
  /** Delay before the next try, doubling with each attempt so far, capped at `maxMs`. */
  delayFor(attempts: number) {
    return Math.min(this.#maxMs, this.#baseMs * 2 ** Math.max(0, attempts - 1));
  }
  failed(id: number, attempts: number, now: number) {
    this.#next.set(id, now + this.delayFor(attempts));
  }
  succeeded(id: number) {
    this.#next.delete(id);
  }
  /** Rows still waiting for their next try; the reader skips them. */
  waiting(now: number): number[] {
    return [...this.#next].filter(([, at]) => at > now).map(([id]) => id);
  }
}

export type OutboxResult = "none" | "processed" | "failed";

/**
 * Claims the oldest row that is ready to handle, runs `dispatch` on it and marks it
 * processed, all in one transaction. A row is ready when no older row of the same order is
 * still unprocessed (or being handled by another worker), and it is not backing off.
 */
export async function processNextOutboxRow(
  db: Database,
  dispatch: Dispatch,
  backoff: Backoff,
  log: Logger,
  now: () => Date = () => new Date(),
): Promise<OutboxResult> {
  const skip = backoff.waiting(now().getTime());
  return db.transaction(async (tx) => {
    const o = schema.outbox;
    const rows = await tx
      .select()
      .from(o)
      .where(
        sql`${o.processedAt} is null
          and not exists (
            select 1 from outbox earlier
            where earlier.order_id = ${o.orderId} and earlier.processed_at is null
              and earlier.id < ${o.id}
          )
          ${
            skip.length > 0
              ? sql`and ${o.id} not in (${sql.join(
                  skip.map((id) => sql`${id}`),
                  sql`, `,
                )})`
              : sql``
          }`,
      )
      .orderBy(o.id)
      .limit(1)
      .for("update", { skipLocked: true });
    const row = rows[0];
    if (!row) return "none";

    try {
      await dispatch(row);
    } catch (error) {
      const attempts = row.attempts + 1;
      await tx
        .update(o)
        .set({ attempts })
        .where(sql`${o.id} = ${row.id}`);
      backoff.failed(row.id, attempts, now().getTime());
      log.error("outbox handler failed", {
        outboxId: row.id,
        kind: row.kind,
        attempts,
        error: describeError(error),
      });
      return "failed";
    }

    await tx
      .update(o)
      .set({ processedAt: now() })
      .where(sql`${o.id} = ${row.id}`);
    backoff.succeeded(row.id);
    return "processed";
  });
}

/**
 * Runs the reader until `stop` is called: drains every ready row, then waits `pollMs`.
 * An unexpected error (database down) is logged and retried on the next poll.
 */
export function startOutboxLoop(
  db: Database,
  dispatch: Dispatch,
  options: { pollMs: number; log: Logger; backoff?: Backoff },
) {
  const backoff = options.backoff ?? new Backoff();
  let running = true;
  let wake: (() => void) | undefined;

  const done = (async () => {
    while (running) {
      let result: OutboxResult = "none";
      try {
        result = await processNextOutboxRow(db, dispatch, backoff, options.log);
      } catch (error) {
        options.log.error("outbox reader error", { error: describeError(error) });
      }
      if (result === "processed" || result === "failed") continue;
      await new Promise<void>((resolve) => {
        wake = resolve;
        setTimeout(resolve, options.pollMs);
      });
    }
  })();

  return {
    async stop() {
      running = false;
      wake?.();
      await done;
    },
  };
}
