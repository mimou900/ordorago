// Order expiry (Task 19, CLAUDE.md rule 11): open orders close at their branch's auto-close
// time, through the state machine, with their event and outbox row. "Later" is a `now` in
// the future, never a changed rule.
import { applyOrderTransition, eq, schema, type Database } from "@ordorago/db";
import { collect, commitReady, requestReady } from "@ordorago/shared/orders";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { expireDueOrders } from "../src/expire.ts";
import {
  eventsFor,
  makeBranch,
  newOrder,
  only,
  openDb,
  orderRow,
  outboxFor,
  staff,
  system,
} from "./helpers.ts";

let db: Database;
let closeDb: () => Promise<void>;
beforeAll(() => {
  ({ db, close: closeDb } = openDb());
});
afterAll(async () => {
  await closeDb();
});

const hours = (h: number) => new Date(Date.now() + h * 60 * 60_000);

describe("expireDueOrders", () => {
  it("closes waiting and ready orders after the branch's auto-close hours, not before", async () => {
    const branchId = await makeBranch(db); // autoCloseHours: 4
    const waiting = await newOrder(db, branchId);
    const ready = await newOrder(db, branchId);
    await applyOrderTransition(db, ready.id, (s) => requestReady(s, new Date(), staff));
    await applyOrderTransition(db, ready.id, (s) => commitReady(s, hours(0.01), system));

    await expireDueOrders(db, hours(3.9));
    expect((await orderRow(db, waiting.id)).status).toBe("WAITING");

    await expireDueOrders(db, hours(4.1));
    for (const id of [waiting.id, ready.id]) {
      const row = await orderRow(db, id);
      expect(row.status).toBe("EXPIRED");
      expect(row.closedAt).not.toBeNull();
      // Its event and outbox row: customers, staff screens and the counter hear of it
      expect((await eventsFor(db, id)).at(-1)).toMatchObject({
        type: "expired",
        actorKind: "system",
      });
      expect((await outboxFor(db, id)).at(-1)).toMatchObject({ kind: "order.expired" });
    }
  });

  it("follows each branch's own setting", async () => {
    const quick = await makeBranch(db);
    const [branch] = await db.select().from(schema.branches).where(eq(schema.branches.id, quick));
    await db
      .update(schema.branches)
      .set({ settings: { ...only(branch, "the branch").settings, autoCloseHours: 1 } })
      .where(eq(schema.branches.id, quick));
    const slow = await makeBranch(db);
    const a = await newOrder(db, quick);
    const b = await newOrder(db, slow);
    await expireDueOrders(db, hours(1.5));
    expect((await orderRow(db, a.id)).status).toBe("EXPIRED");
    expect((await orderRow(db, b.id)).status).toBe("WAITING");
  });

  it("drops a pending READY, so it can never commit afterwards", async () => {
    const order = await newOrder(db);
    await applyOrderTransition(db, order.id, (s) => requestReady(s, hours(4.05), staff));
    await expireDueOrders(db, hours(4.06));
    const row = await orderRow(db, order.id);
    expect(row).toMatchObject({ status: "EXPIRED", readyPendingUntil: null });
    const late = await applyOrderTransition(db, order.id, (s) =>
      commitReady(s, hours(4.2), system),
    );
    expect(late.ok).toBe(false);
  });

  it("leaves closed orders alone and writes nothing twice", async () => {
    const order = await newOrder(db);
    await applyOrderTransition(db, order.id, (s) => requestReady(s, new Date(), staff));
    await applyOrderTransition(db, order.id, (s) => commitReady(s, hours(0.01), system));
    await applyOrderTransition(db, order.id, (s) => collect(s, hours(0.02), staff));
    const before = (await eventsFor(db, order.id)).length;
    await expireDueOrders(db, hours(10));
    await expireDueOrders(db, hours(11));
    expect((await orderRow(db, order.id)).status).toBe("COLLECTED");
    expect((await eventsFor(db, order.id)).length).toBe(before);
  });
});
