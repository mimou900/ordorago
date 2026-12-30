import { describe, expect, it } from "vitest";
import {
  ARRIVAL_MAX_MS,
  ARRIVALS_MAX,
  ARRIVALS_PER_ADDRESS,
  ARRIVALS_WINDOW_MS,
  arrivalFormat,
  nextArrivalNumber,
} from "./arrivals.ts";

it("one address never holds more than half the places, also over two counting windows", () => {
  expect(ARRIVALS_WINDOW_MS).toBeGreaterThanOrEqual(ARRIVAL_MAX_MS);
  expect(ARRIVALS_PER_ADDRESS * 2).toBeLessThanOrEqual(ARRIVALS_MAX / 2);
});

describe("numbers for phones where receipts have their own", () => {
  const format = arrivalFormat(null);
  it("counts on from the last one and skips those in use", () => {
    expect(nextArrivalNumber(format, null, new Set())).toBe("K1");
    expect(nextArrivalNumber(format, "K7", new Set(["K8", "K9"]))).toBe("K10");
  });
  it("starts again after 99, and says so when all are in use", () => {
    expect(nextArrivalNumber(format, "K99", new Set())).toBe("K1");
    const all = new Set(Array.from({ length: 99 }, (_, i) => `K${i + 1}`));
    expect(nextArrivalNumber(format, "K5", all)).toBeNull();
  });
  it("never uses the letter the receipts have", () => {
    expect(nextArrivalNumber(arrivalFormat("k"), null, new Set())).toBe("R1");
    expect(nextArrivalNumber(arrivalFormat("A"), null, new Set())).toBe("K1");
  });
  it("an older number of another kind starts at one", () => {
    expect(nextArrivalNumber(format, "041", new Set())).toBe("K1");
  });
});
