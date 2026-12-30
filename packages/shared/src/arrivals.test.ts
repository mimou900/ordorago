import { describe, expect, it } from "vitest";
import { ARRIVALS_MAX, arrivalFormat, arrivalRoom, nextArrivalNumber } from "./arrivals.ts";

describe("room at the counter", () => {
  it.each([1, 2, 9, 10, 30, 99, 999, 100_000])("with %i numbers", (numbers) => {
    const { places, perAddress } = arrivalRoom(numbers);
    expect(places).toBeGreaterThanOrEqual(1);
    expect(places).toBeLessThanOrEqual(ARRIVALS_MAX);
    expect(perAddress).toBeGreaterThanOrEqual(1);
    expect(perAddress).toBeLessThanOrEqual(places);
    // Something is left for staff, and one address can't take everything
    if (numbers > 1) expect(places).toBeLessThan(numbers);
    if (numbers >= 30) expect(perAddress * 4).toBeLessThanOrEqual(places);
  });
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
