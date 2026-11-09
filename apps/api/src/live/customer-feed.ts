// Customer streams of one API instance, grouped by branch. One Redis watch per branch; on a
// change, the views of the affected orders are loaded once and given to every phone that
// follows them. Staff-only messages (a new order, the pending READY, its undo) are dropped
// here, before any database read: a customer stream can never learn of them.
import type { Database } from "@ordorago/db";
import { QUEUE_KINDS } from "@ordorago/shared/live";
import { loadCustomerViews, type CustomerViewResult } from "../customer-view.ts";
import type { LiveHub, LiveSignal } from "./hub.ts";

export type CustomerWatcher = (result: CustomerViewResult | undefined) => void;

interface BranchGroup {
  orders: Map<string, Set<CustomerWatcher>>;
  subscribed: Promise<() => Promise<void>>;
}

export class CustomerFeed {
  readonly #hub: LiveHub;
  readonly #db: Database;
  readonly #groups = new Map<string, BranchGroup>();

  constructor(hub: LiveHub, db: Database) {
    this.#hub = hub;
    this.#db = db;
  }

  /**
   * Follows one order: `watcher` gets its current view first, then every change. Resolves
   * once the first view was given; returns the function that stops following.
   */
  async watch(
    order: { id: string; branchId: string },
    watcher: CustomerWatcher,
  ): Promise<() => Promise<void>> {
    const { id, branchId } = order;
    let group = this.#groups.get(branchId);
    if (!group) {
      const created: BranchGroup = {
        orders: new Map(),
        subscribed: this.#hub.watch(branchId, (signal) => this.#onSignal(branchId, signal)),
      };
      this.#groups.set(branchId, created);
      group = created;
    }
    let watchers = group.orders.get(id);
    if (!watchers) {
      watchers = new Set();
      group.orders.set(id, watchers);
    }
    watchers.add(watcher);

    const stop = async () => {
      const current = this.#groups.get(branchId);
      const set = current?.orders.get(id);
      if (!current || !set?.delete(watcher)) return;
      if (set.size === 0) current.orders.delete(id);
      if (current.orders.size > 0) return;
      this.#groups.delete(branchId);
      try {
        await (
          await current.subscribed
        )();
      } catch {
        // The subscription never started; nothing to undo
      }
    };

    try {
      await group.subscribed;
      // Through the branch's queue, so no change handled before it can arrive after it
      await this.#hub.run(branchId, async () => {
        watcher((await loadCustomerViews(this.#db, [id])).get(id));
      });
    } catch (error) {
      await stop();
      throw error;
    }
    return stop;
  }

  async #onSignal(branchId: string, signal: LiveSignal) {
    if ("audience" in signal && signal.audience !== "all") return;
    const group = this.#groups.get(branchId);
    if (!group) return;
    const everyone = "resync" in signal || QUEUE_KINDS.has(signal.kind);
    const ids = everyone
      ? [...group.orders.keys()]
      : group.orders.has(signal.orderId)
        ? [signal.orderId]
        : [];
    if (ids.length === 0) return;
    const views = await loadCustomerViews(this.#db, ids);
    for (const id of ids) {
      for (const watcher of group.orders.get(id) ?? []) watcher(views.get(id));
    }
  }
}
