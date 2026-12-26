// The App Store review counter (decision 51): orders at the named branches go READY on their
// own a minute after they were placed, through the state machine like a staff tap (request,
// 3-second window, commit), each step with its event and outbox row. Other branches are never
// touched. "Later" is a `now` in the future.
import { schema, sql, type Database } from "@ordorago/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { advanceReviewOrders } from "../src/review-counter.ts";
import { eventsFor, makeBranch, newOrder, openDb, orderRow, outboxFor } from "./helpers.ts";

let db: Database;
let closeDb: () => Promise<void>;
beforeAll(() => {
  ({ db, close: closeDb } = openDb());
});
afterAll(async () => {
  await closeDb();
});

const seconds = (s: number) => new Date(Date.now() + s * 1000);

describe("advanceReviewOrders", () => {
  it("taps READY after a minute, then commits it once the undo window ends", async () => {
    const review = await makeBranch(db);
    const order = await newOrder(db, review);

    // Too early: nothing happens
    expect(await advanceReviewOrders(db, [review], seconds(50))).toEqual({
      requested: 0,
      committed: 0,
    });
    expect((await orderRow(db, order.id)).readyPendingUntil).toBeNull();

    // A minute in: the READY tap, held for its 3-second window
    expect(await advanceReviewOrders(db, [review], seconds(61))).toEqual({
      requested: 1,
      committed: 0,
    });
    const pending = await orderRow(db, order.id);
    expect(pending.status).toBe("WAITING");
    expect(pending.readyPendingUntil).not.toBeNull();
    // Its commit is booked for the end of the window, whenever this check runs next
    const booked = await db
      .select({ name: schema.jobs.name })
      .from(schema.jobs)
      .where(sql`${schema.jobs.key} like ${`commit-ready-${order.id}-%`}`);
    expect(booked).toEqual([{ name: "commit-ready" }]);

    // Still inside the window: not committed yet, and not tapped twice
    expect(await advanceReviewOrders(db, [review], seconds(62))).toEqual({
      requested: 0,
      committed: 0,
    });

    // After the window: READY, with its events and the outbox row that sends the alert
    expect(await advanceReviewOrders(db, [review], seconds(65))).toEqual({
      requested: 0,
      committed: 1,
    });
    expect((await orderRow(db, order.id)).status).toBe("READY");
    const events = (await eventsFor(db, order.id)).map((e) => [e.type, e.actorKind]);
    expect(events.slice(-2)).toEqual([
      ["ready_requested", "system"],
      ["ready", "system"],
    ]);
    expect((await outboxFor(db, order.id)).at(-1)).toMatchObject({ kind: "order.ready" });

    // Nothing more to do: READY is never sent twice
    expect(await advanceReviewOrders(db, [review], seconds(120))).toEqual({
      requested: 0,
      committed: 0,
    });
  });

  it("never touches orders at other branches", async () => {
    const review = await makeBranch(db);
    const real = await makeBranch(db);
    const order = await newOrder(db, real);
    await advanceReviewOrders(db, [review], seconds(61));
    await advanceReviewOrders(db, [review], seconds(65));
    const row = await orderRow(db, order.id);
    expect(row).toMatchObject({ status: "WAITING", readyPendingUntil: null });
  });

  it("does nothing, and reads nothing, with no review branch set", async () => {
    const order = await newOrder(db);
    expect(await advanceReviewOrders(db, [], seconds(600))).toEqual({
      requested: 0,
      committed: 0,
    });
    expect((await orderRow(db, order.id)).readyPendingUntil).toBeNull();
  });
});
