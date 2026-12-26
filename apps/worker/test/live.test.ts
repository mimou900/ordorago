// The outbox's live-update handler: one message per row, on the order's branch channel,
// naming the order and nothing else about it.
import { randomBytes, randomUUID } from "node:crypto";
import { applyOrderTransition } from "@ordorago/db";
import { liveChannel, parseLiveMessage } from "@ordorago/shared/live";
import { commitReady, requestReady } from "@ordorago/shared/orders";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLivePublisher } from "../src/live.ts";
import {
  makeBranch,
  newOrder,
  only,
  openDb,
  outboxFor,
  staff,
  system,
  waitFor,
} from "./helpers.ts";

const { db, live, close } = openDb();
// No other test file listens under this prefix
const prefix = `test-${randomBytes(6).toString("hex")}`;
let branchId: string;
const received: { channel: string; raw: string }[] = [];

beforeAll(async () => {
  branchId = await makeBranch(db);
  const channel = liveChannel(prefix, branchId);
  await live.subscribe(
    channel,
    (raw) => received.push({ channel, raw }),
    () => {},
  );
});
afterAll(async () => {
  await close();
});

describe("live publisher", () => {
  it("publishes an outbox row on its branch's channel, naming only the order and the kind", async () => {
    const order = await newOrder(db, branchId);
    const t0 = new Date(Date.now() - 10_000);
    await applyOrderTransition(db, order.id, (s) => requestReady(s, t0, staff));
    await applyOrderTransition(db, order.id, (s) => commitReady(s, new Date(), system));
    const row = only((await outboxFor(db, order.id))[0], "the READY outbox row");

    const publish = createLivePublisher(db, live, prefix);
    expect(await publish(row)).toBe(true);

    expect(await waitFor(async () => received.some((m) => m.raw.includes(order.id)))).toBe(true);
    const message = only(
      received.find((m) => m.raw.includes(order.id)),
      "the published message",
    );
    expect(message.channel).toBe(liveChannel(prefix, order.branchId));
    expect(JSON.parse(message.raw)).toEqual({
      orderId: order.id,
      audience: "all",
      kind: "order.ready",
    });
    expect(parseLiveMessage(message.raw)).not.toBeNull();
  });

  it("publishes nothing for an order that no longer exists", async () => {
    const publish = createLivePublisher(db, live, prefix);
    const orderId = randomUUID();
    expect(await publish({ orderId, kind: "order.ready" })).toBe(false);
    await new Promise((r) => setTimeout(r, 100));
    expect(received.some((m) => m.raw.includes(orderId))).toBe(false);
  });
});
