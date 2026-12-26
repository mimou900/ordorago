// One LISTEN connection per API instance. A branch's channel is subscribed while at least one
// stream watches it. All work for one branch (snapshots and messages) runs one at a time, in
// arrival order, so a stream never sends an older view after a newer one.
import type { LiveBus } from "@ordorago/db";
import { liveChannel, parseLiveMessage, type LiveMessage } from "@ordorago/shared/live";
import type { FastifyBaseLogger } from "fastify";

/** A message, or a resync after the subscriber reconnected (messages may have been missed). */
export type LiveSignal = LiveMessage | { resync: true };
export type LiveHandler = (signal: LiveSignal) => Promise<void> | void;

export class LiveHub {
  readonly #bus: LiveBus;
  readonly #prefix: string;
  readonly #log: FastifyBaseLogger;
  readonly #handlers = new Map<string, Set<LiveHandler>>();
  readonly #chains = new Map<string, Promise<void>>();
  /** Listening to each watched branch; a second watcher waits for it too. */
  readonly #subscribed = new Map<string, Promise<() => Promise<void>>>();

  constructor(bus: LiveBus, prefix: string, log: FastifyBaseLogger) {
    this.#bus = bus;
    this.#prefix = prefix;
    this.#log = log;
  }

  #subscribe(branchId: string) {
    const channel = liveChannel(this.#prefix, branchId);
    let listening = false;
    return this.#bus.subscribe(
      channel,
      (raw) => {
        const message = parseLiveMessage(raw);
        if (message) this.#deliver(branchId, message);
        else this.#log.warn({ channel }, "ignored a malformed live message");
      },
      () => {
        // Back after a lost connection: anything published meanwhile was lost, so every
        // watcher rebuilds its view from the database
        if (listening) this.#deliver(branchId, { resync: true });
        listening = true;
      },
    );
  }

  /** Runs `task` in the branch's queue, after everything already queued for it. */
  run(branchId: string, task: () => Promise<void> | void): Promise<void> {
    const previous = this.#chains.get(branchId) ?? Promise.resolve();
    const next = previous.then(task).catch((error: unknown) => {
      this.#log.error({ err: error, branchId }, "live update failed");
    });
    this.#chains.set(branchId, next);
    void next.then(() => {
      if (this.#chains.get(branchId) === next) this.#chains.delete(branchId);
    });
    return next;
  }

  /** Starts calling `handler` for the branch's changes. Resolves once subscribed. */
  async watch(branchId: string, handler: LiveHandler): Promise<() => Promise<void>> {
    let set = this.#handlers.get(branchId);
    let subscribed = this.#subscribed.get(branchId);
    if (!set || !subscribed) {
      set = new Set();
      this.#handlers.set(branchId, set);
      subscribed = this.#subscribe(branchId);
      this.#subscribed.set(branchId, subscribed);
    }
    set.add(handler);
    const stop = async () => {
      const current = this.#handlers.get(branchId);
      if (!current?.delete(handler) || current.size > 0) return;
      this.#handlers.delete(branchId);
      this.#subscribed.delete(branchId);
      try {
        await (
          await subscribed
        )();
      } catch (error) {
        this.#log.warn({ err: error, branchId }, "live unsubscribe failed");
      }
    };
    try {
      await subscribed;
    } catch (error) {
      await stop();
      throw error;
    }
    return stop;
  }

  #deliver(branchId: string, signal: LiveSignal) {
    void this.run(branchId, async () => {
      const handlers = [...(this.#handlers.get(branchId) ?? [])];
      await Promise.all(handlers.map(async (h) => h(signal)));
    });
  }
}
