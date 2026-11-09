// One Redis subscriber per API instance. A branch's channel is subscribed while at least one
// stream watches it. All work for one branch (snapshots and messages) runs one at a time, in
// arrival order, so a stream never sends an older view after a newer one.
import { liveChannel, parseLiveMessage, type LiveMessage } from "@ordorago/shared/live";
import type { FastifyBaseLogger } from "fastify";
import type { Redis } from "ioredis";

/** A message, or a resync after the subscriber reconnected (messages may have been missed). */
export type LiveSignal = LiveMessage | { resync: true };
export type LiveHandler = (signal: LiveSignal) => Promise<void> | void;

export class LiveHub {
  readonly #subscriber: Redis;
  readonly #prefix: string;
  readonly #log: FastifyBaseLogger;
  readonly #handlers = new Map<string, Set<LiveHandler>>();
  readonly #branchOf = new Map<string, string>();
  readonly #chains = new Map<string, Promise<void>>();
  /** The SUBSCRIBE of each watched branch; a second watcher waits for it too. */
  readonly #subscribed = new Map<string, Promise<unknown>>();
  #connectedOnce = false;

  constructor(subscriber: Redis, prefix: string, log: FastifyBaseLogger) {
    this.#subscriber = subscriber;
    this.#prefix = prefix;
    this.#log = log;
    subscriber.on("message", (channel: string, raw: string) => {
      const branchId = this.#branchOf.get(channel);
      if (!branchId) return;
      const message = parseLiveMessage(raw);
      if (!message) {
        this.#log.warn({ channel }, "ignored a malformed live message");
        return;
      }
      this.#deliver(branchId, message);
    });
    // ioredis subscribes again by itself after a reconnect; anything published meanwhile
    // was lost, so every watcher rebuilds its view from the database.
    subscriber.on("ready", () => {
      if (this.#connectedOnce) {
        for (const branchId of this.#handlers.keys()) this.#deliver(branchId, { resync: true });
      }
      this.#connectedOnce = true;
    });
    subscriber.on("error", (error: Error) => this.#log.error({ err: error }, "live subscriber"));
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
    if (!set) {
      set = new Set();
      this.#handlers.set(branchId, set);
      const channel = liveChannel(this.#prefix, branchId);
      this.#branchOf.set(channel, branchId);
      this.#subscribed.set(branchId, this.#subscriber.subscribe(channel));
    }
    set.add(handler);
    const stop = async () => {
      const current = this.#handlers.get(branchId);
      if (!current?.delete(handler) || current.size > 0) return;
      this.#handlers.delete(branchId);
      const channel = liveChannel(this.#prefix, branchId);
      this.#branchOf.delete(channel);
      this.#subscribed.delete(branchId);
      try {
        await this.#subscriber.unsubscribe(channel);
      } catch (error) {
        this.#log.warn({ err: error, branchId }, "live unsubscribe failed");
      }
    };
    try {
      await this.#subscribed.get(branchId);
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
