import { describe, expect, it } from "vitest";
import {
  nextOrderNumber,
  numbersIn,
  parseOrderNumber,
  type NumberFormat,
} from "./number-format.ts";

const range: NumberFormat = { kind: "range", min: 1, max: 999 };
const prefix: NumberFormat = { kind: "prefix", prefix: "A", digits: 3 };

describe("range format", () => {
  it.each([
    ["34", "034"],
    ["034", "034"],
    ["1", "001"],
    ["999", "999"],
    [" 34 ", "034"],
    ["#34", "034"],
  ])("accepts %j as %j", (input, expected) => {
    expect(parseOrderNumber(input, range)).toEqual({ ok: true, number: expected });
  });

  it("gives every spelling of one number the same value, so they share one order", () => {
    const values = ["34", "034", "0034", "#034"].map((n) => parseOrderNumber(n, range));
    expect(new Set(values.map((v) => (v.ok ? v.number : v.error))).size).toBe(1);
  });

  it.each([
    ["0", "out_of_range"],
    ["1000", "out_of_range"],
    ["", "empty"],
    ["   ", "empty"],
    ["3a", "not_a_number"],
    ["-3", "not_a_number"],
    ["3.5", "not_a_number"],
    ["A034", "not_a_number"],
  ])("rejects %j (%s)", (input, error) => {
    expect(parseOrderNumber(input, range)).toEqual({ ok: false, error });
  });

  it("pads to the width of max", () => {
    expect(parseOrderNumber("7", { kind: "range", min: 1, max: 50 })).toEqual({
      ok: true,
      number: "07",
    });
    expect(parseOrderNumber("7", { kind: "range", min: 0, max: 9999 })).toEqual({
      ok: true,
      number: "0007",
    });
  });

  it("accepts Arabic-Indic and Eastern Arabic-Indic digits", () => {
    expect(parseOrderNumber("٣٤", range)).toEqual({ ok: true, number: "034" });
    expect(parseOrderNumber("۳۴", range)).toEqual({ ok: true, number: "034" });
  });

  it("accepts full-width digits", () => {
    expect(parseOrderNumber("３４", range)).toEqual({ ok: true, number: "034" });
  });
});

describe("prefix format", () => {
  it.each([
    ["A034", "A034"],
    ["a034", "A034"],
    ["A34", "A034"],
    ["a 34", "A034"],
    ["A-34", "A034"],
    ["#A034", "A034"],
  ])("accepts %j as %j", (input, expected) => {
    expect(parseOrderNumber(input, prefix)).toEqual({ ok: true, number: expected });
  });

  it("accepts the digits alone and adds the branch prefix", () => {
    expect(parseOrderNumber("34", prefix)).toEqual({ ok: true, number: "A034" });
  });

  it("handles multi-letter prefixes", () => {
    const k7: NumberFormat = { kind: "prefix", prefix: "K7", digits: 2 };
    expect(parseOrderNumber("k705", k7)).toEqual({ ok: true, number: "K705" });
  });

  it.each([
    ["B034", "wrong_prefix"],
    ["A1034", "out_of_range"],
    ["A", "not_a_number"],
    ["", "empty"],
    ["A03x", "not_a_number"],
  ])("rejects %j (%s)", (input, error) => {
    expect(parseOrderNumber(input, prefix)).toEqual({ ok: false, error });
  });

  it("rejects a very long input before doing any work", () => {
    expect(parseOrderNumber("1".repeat(65), range)).toEqual({ ok: false, error: "too_long" });
  });
});

describe("the next number ORDORAGO gives", () => {
  const none = new Set<string>();
  it.each<[string, NumberFormat, string | null, string[], string | null]>([
    ["starts at the first number", range, null, [], "001"],
    ["starts at the format's own minimum", { kind: "range", min: 100, max: 200 }, null, [], "100"],
    ["never gives zero", { kind: "range", min: 0, max: 99 }, null, [], "01"],
    ["follows the last one", range, "034", [], "035"],
    ["skips numbers still open", range, "034", ["035", "036"], "037"],
    ["goes back to the start after the highest", range, "999", [], "001"],
    ["skips open ones after going back", range, "998", ["999", "001"], "002"],
    ["keeps the letter and its width", prefix, "A009", [], "A010"],
    ["starts letters at 1 and wraps", prefix, "A999", [], "A001"],
    ["starts over when the last one is outside a new format", range, "A034", [], "001"],
    ["says so when every number is open", { kind: "range", min: 1, max: 2 }, "1", ["1", "2"], null],
  ])("%s", (_what, format, last, taken, expected) => {
    expect(nextOrderNumber(format, last, new Set(taken))).toBe(expected);
  });

  it("always gives a number its own format accepts", () => {
    for (const format of [range, prefix]) {
      let last: string | null = null;
      for (let i = 0; i < 1_100; i += 1) {
        last = nextOrderNumber(format, last, none);
        expect(parseOrderNumber(last ?? "", format)).toEqual({ ok: true, number: last });
      }
    }
  });
});

describe("numbersIn", () => {
  it.each([
    [{ kind: "range", min: 1, max: 999 }, 999],
    [{ kind: "range", min: 5, max: 5 }, 1],
    [{ kind: "prefix", prefix: "A", digits: 2 }, 99],
  ] as const)("%j has %i numbers", (format, count) => {
    expect(numbersIn(format)).toBe(count);
  });
});
