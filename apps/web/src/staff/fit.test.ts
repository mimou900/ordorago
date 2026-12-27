import { describe, expect, it } from "vitest";
import { fitTiles, READY_STEPS, stepFor, WAITING_STEPS } from "./fit";

describe("how big the numbers are", () => {
  const list = { width: 770, height: 466 };
  const fit = (count: number) =>
    fitTiles(list.width, list.height, stepFor(count, WAITING_STEPS), 78);

  it("few orders are big, many are smaller, and never under 64 px", () => {
    const sizes = [4, 16, 40, 78].map((n) => fit(n)?.number ?? 0);
    expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
    expect(sizes[0]).toBeGreaterThan(70);
    for (const n of [4, 16, 40, 78, 200]) expect(fit(n)?.row).toBeGreaterThanOrEqual(64);
  });

  it("one order more in the same step changes nothing", () => {
    expect(fit(11)).toEqual(fit(20));
    expect(stepFor(6, READY_STEPS)).toBe(stepFor(7, READY_STEPS));
  });

  it("every order of a step fits without scrolling on a tablet", () => {
    for (const step of [9, 20, 42]) {
      const f = fitTiles(list.width, list.height, step, 78);
      const rows = Math.ceil(step / (f?.columns ?? 1));
      expect(rows * (f?.row ?? 0) + (rows - 1) * 10).toBeLessThanOrEqual(list.height);
    }
  });

  it("knows nothing before the list has a size", () => {
    expect(fitTiles(0, 0, 9, 78)).toBeNull();
  });
});
