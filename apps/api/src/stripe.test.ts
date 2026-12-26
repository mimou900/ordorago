import { expect, it } from "vitest";
import { addMonths } from "./billing.ts";
import { formOf } from "./stripe.ts";

it("writes nested values the way Stripe reads them", () => {
  const form = formOf({ a: [{ b: { c: 1 } }, "x"], gone: undefined, clear: null, yes: true });
  expect([...form]).toEqual([
    ["a[0][b][c]", "1"],
    ["a[1]", "x"],
    ["clear", ""],
    ["yes", "true"],
  ]);
});

it("counts months as Stripe does: the last day when the day is missing", () => {
  const day = (s: string, n: number) => addMonths(new Date(s), n).toISOString().slice(0, 10);
  expect(day("2027-01-31T10:00:00Z", 1)).toBe("2027-02-28");
  expect(day("2026-12-25T10:00:00Z", 27)).toBe("2029-03-25");
  expect(day("2027-08-31T10:00:00Z", 6)).toBe("2028-02-29");
});
