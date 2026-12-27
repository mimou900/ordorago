import { describe, expect, it } from "vitest";
import {
  applyOrder,
  columns,
  displayNumber,
  keepPlaces,
  keypadAction,
  lateOrders,
  maxDigits,
  minutesSince,
  numberToAdd,
  readyMinutes,
  type StaffOrder,
} from "./queue";

const T0 = Date.parse("2026-11-17T12:00:00.000Z");
const iso = (ms: number) => new Date(T0 + ms).toISOString();

function order(over: Partial<StaffOrder> & { number: string }): StaffOrder {
  return {
    id: `id-${over.number}`,
    status: "WAITING",
    createdAt: iso(0),
    readyPendingUntil: null,
    readyAt: null,
    acknowledgedAt: null,
    collectedAt: null,
    onTheWay: false,
    recalled: false,
    closedAt: null,
    ...over,
  };
}

const range = { kind: "range", min: 1, max: 999 } as const;
const prefix = { kind: "prefix", prefix: "a", digits: 3 } as const;

describe("applyOrder", () => {
  it("adds, replaces and keeps the queue oldest first", () => {
    const a = order({ number: "001", createdAt: iso(1000) });
    const b = order({ number: "002", createdAt: iso(0) });
    const q = applyOrder(applyOrder([], a), b);
    expect(q.map((o) => o.number)).toEqual(["002", "001"]);
    const readyA = { ...a, status: "READY" as const };
    expect(applyOrder(q, readyA).find((o) => o.id === a.id)?.status).toBe("READY");
  });

  it("drops closed orders", () => {
    const a = order({ number: "001" });
    for (const status of ["COLLECTED", "CANCELLED", "EXPIRED"] as const) {
      expect(applyOrder([a], { ...a, status })).toEqual([]);
    }
  });
});

describe("columns", () => {
  it("Waiting holds pending READY too; READY splits by acknowledgement", () => {
    const q = [
      order({ number: "001" }),
      order({ number: "002", readyPendingUntil: iso(3000) }),
      order({ number: "003", status: "READY" }),
      order({ number: "004", status: "READY", onTheWay: true }),
    ];
    const c = columns(q);
    expect(c.waiting.map((o) => o.number)).toEqual(["001", "002"]);
    expect(c.ready.map((o) => o.number)).toEqual(["003"]);
    expect(c.onTheWay.map((o) => o.number)).toEqual(["004"]);
  });
});

describe("places on the staff screen", () => {
  it("keeps what left as an empty place and puts new orders at the end", () => {
    expect(keepPlaces([], ["a", "b"])).toEqual(["a", "b"]);
    expect(keepPlaces(["a", "b", "c"], ["a", "c", "d"])).toEqual(["a", "b", "c", "d"]);
    // Taken back while its place is still there: it returns to it
    expect(keepPlaces(["a", "b"], ["b", "a"])).toEqual(["a", "b"]);
  });
});

describe("late orders", () => {
  const waitingSince = (minutes: number, number: string) =>
    order({ number, createdAt: iso(-minutes * 60_000) });

  it("are the four oldest that wait 10 minutes or more", () => {
    const orders = [30, 25, 20, 15, 12, 9].map((m, i) => waitingSince(m, `10${i}`));
    expect([...lateOrders(orders, T0)]).toEqual(["id-100", "id-101", "id-102", "id-103"]);
    expect([...lateOrders([waitingSince(10, "1"), waitingSince(9, "2")], T0)]).toEqual(["id-1"]);
  });

  it("never count one that is about to be ready", () => {
    const pending = { ...waitingSince(20, "1"), readyPendingUntil: iso(3_000) };
    expect(lateOrders([pending], T0).size).toBe(0);
  });
});

describe("a ready order nobody comes for", () => {
  it("says its minutes from the fifth on", () => {
    const now = Date.parse("2026-12-28T12:10:00Z");
    const ready = (readyAt: string | null) => order({ number: "034", status: "READY", readyAt });
    expect(readyMinutes(ready("2026-12-28T12:05:01Z"), now)).toBeNull();
    expect(readyMinutes(ready("2026-12-28T12:05:00Z"), now)).toBe(5);
    expect(readyMinutes(ready(null), now)).toBeNull();
  });
});

describe("the number to add", () => {
  it("follows the last one, skipping open ones; none before the first", () => {
    expect(numberToAdd(range, null, [])).toBeNull();
    expect(numberToAdd(range, "034", [order({ number: "035" })])).toBe("036");
    // Closed orders give their number back
    expect(numberToAdd(range, "034", [order({ number: "035", status: "COLLECTED" })])).toBe("035");
  });
});

describe("minutesSince", () => {
  it("counts whole minutes, never negative", () => {
    expect(minutesSince(iso(0), T0 + 9 * 60_000 + 59_000)).toBe(9);
    expect(minutesSince(iso(60_000), T0)).toBe(0);
  });
});

describe("keypad", () => {
  it("empty, then READY for a number nobody connected to", () => {
    expect(keypadAction("", range, [])).toEqual({ kind: "empty" });
    expect(keypadAction("34", range, [])).toEqual({ kind: "ready", number: "034", order: null });
  });

  it("refuses a number outside the branch's format", () => {
    expect(keypadAction("1250", range, [])).toMatchObject({ kind: "invalid" });
    expect(keypadAction("0", range, [])).toMatchObject({ kind: "invalid" });
  });

  it("READY for a waiting order, nothing while its window runs, Collected once ready", () => {
    const waiting = order({ number: "034" });
    expect(keypadAction("34", range, [waiting])).toMatchObject({ kind: "ready", order: waiting });
    const pending = { ...waiting, readyPendingUntil: iso(3000) };
    expect(keypadAction("34", range, [pending])).toMatchObject({ kind: "pending" });
    const ready = { ...waiting, status: "READY" as const, readyAt: iso(0) };
    expect(keypadAction("034", range, [ready])).toMatchObject({ kind: "collect", order: ready });
  });

  it("adds the branch's prefix and pads to its digits", () => {
    expect(displayNumber("34", prefix)).toBe("A34");
    expect(displayNumber("", prefix)).toBe("");
    expect(keypadAction("34", prefix, [])).toMatchObject({ kind: "ready", number: "A034" });
    expect(maxDigits(prefix)).toBe(3);
    expect(maxDigits(range)).toBe(3);
  });
});
