import { describe, expect, it } from "vitest";
import { parseOrderNumber, type NumberFormat } from "./number-format.ts";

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
