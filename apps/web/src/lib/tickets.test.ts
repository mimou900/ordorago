import { parseOrderNumber, type NumberFormat } from "@ordorago/shared/number-format";
import { describe, expect, it } from "vitest";
import { ticketNumbers } from "./tickets";

const range: NumberFormat = { kind: "range", min: 1, max: 130 };

describe("ticketNumbers", () => {
  it("prints 60 at a time, in the restaurant's own numbers", () => {
    const first = ticketNumbers(range);
    expect(first.numbers).toHaveLength(60);
    expect(first.numbers[0]).toBe("001");
    expect(first).toMatchObject({ previous: null, next: 61 });
    const last = ticketNumbers(range, 121);
    expect(last.numbers).toEqual(expect.arrayContaining(["121", "130"]));
    expect(last).toMatchObject({ previous: 61, next: null });
  });

  it("stays inside the format, whatever the address says", () => {
    expect(ticketNumbers(range, -5).numbers[0]).toBe("001");
    expect(ticketNumbers(range, 9999).numbers).toEqual(["130"]);
  });

  it("every ticket opens an order in that format", () => {
    const format: NumberFormat = { kind: "prefix", prefix: "A", digits: 3 };
    for (const number of ticketNumbers(format).numbers) {
      expect(parseOrderNumber(number, format)).toEqual({ ok: true, number });
    }
  });
});
