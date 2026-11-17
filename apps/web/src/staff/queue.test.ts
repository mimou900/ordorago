import { describe, expect, it } from "vitest";
import {
  applyOrder,
  columns,
  displayNumber,
  keypadAction,
  maxDigits,
  minutesSince,
  pendingLeft,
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

describe("pendingLeft", () => {
  it("is the server's time left, never above 3 s, never below 0", () => {
    const o = order({ number: "001", readyPendingUntil: iso(3000) });
    expect(pendingLeft(o, T0 + 1000)).toBe(2000);
    expect(pendingLeft(o, T0 - 60_000)).toBe(3000); // tablet clock behind the server's
    expect(pendingLeft(o, T0 + 9000)).toBe(0);
    expect(pendingLeft(order({ number: "002" }), T0)).toBeNull();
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
