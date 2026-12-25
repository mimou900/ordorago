import { describe, expect, it } from "vitest";
import { SCAN_OFFER_MS, resolveScan, type ScanOrder } from "./scan.ts";

const now = new Date("2026-12-25T12:00:00Z");
const order = (number: string, secondsAgo: number, more: Partial<ScanOrder> = {}): ScanOrder => ({
  id: `id-${number}`,
  number,
  createdAt: new Date(now.getTime() - secondsAgo * 1000),
  scannedAt: null,
  skippedAt: null,
  confirmedAt: null,
  ...more,
});
const scan = (orders: ScanOrder[], ...refused: string[]) =>
  resolveScan(orders, new Set(refused.map((n) => `id-${n}`)), now);

// The situations of docs/design/counter-code.html, in its order
describe("what the printed code opens", () => {
  it("normal order: the one waiting for its scan", () => {
    expect(scan([order("33", 90, { confirmedAt: now }), order("34", 5)])).toEqual({
      kind: "open",
      id: "id-34",
    });
  });

  it("34 did not scan and was skipped: the next customer gets 35", () => {
    expect(scan([order("34", 30, { skippedAt: now }), order("35", 5)])).toEqual({
      kind: "open",
      id: "id-35",
    });
  });

  it("34 scans after all: sees 35, says no, and is offered 34", () => {
    const orders = [order("34", 30, { skippedAt: now }), order("35", 5)];
    expect(scan(orders, "35")).toEqual({ kind: "pick", numbers: ["34"] });
  });

  it("two cashiers at once: asks, and once one is taken the other opens directly", () => {
    const [a, b] = [order("34", 5), order("35", 4)];
    expect(scan([a, b])).toEqual({ kind: "pick", numbers: ["35", "34"] });
    expect(scan([{ ...a, scannedAt: now, confirmedAt: now }, b])).toEqual({
      kind: "open",
      id: "id-35",
    });
  });

  it("scans too early: nothing to open yet", () => {
    expect(scan([])).toEqual({ kind: "early" });
    expect(scan([order("33", 60, { confirmedAt: now })])).toEqual({ kind: "early" });
    // Somebody without a phone, minutes ago, is not a reason to ask for a number
    expect(scan([order("20", 900, { skippedAt: now })])).toEqual({ kind: "early" });
  });

  it("scans late: an old order never opens by guessing", () => {
    const limit = SCAN_OFFER_MS / 1000;
    expect(scan([order("34", limit)])).toEqual({ kind: "open", id: "id-34" });
    expect(scan([order("34", limit + 1)])).toEqual({ kind: "type" });
  });

  it("very busy: the newest three, newest first", () => {
    const orders = [order("31", 40), order("32", 30), order("33", 20), order("34", 10)];
    expect(scan(orders)).toEqual({ kind: "pick", numbers: ["34", "33", "32"] });
  });

  it("a second phone on an order nobody confirmed sees it too", () => {
    expect(scan([order("34", 10, { scannedAt: now })])).toEqual({ kind: "open", id: "id-34" });
  });

  it("said no to everything: types the number", () => {
    expect(scan([order("34", 10)], "34")).toEqual({ kind: "type" });
  });
});
