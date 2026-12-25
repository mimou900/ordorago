// Numbered paper tickets (decision 63): each carries its own number's code.
import type { NumberFormat } from "@ordorago/shared/number-format";

/** Twelve to an A4 sheet, five sheets at a time: a browser prints that in one go. */
export const TICKETS_PER_PRINT = 60;

export interface TicketPage {
  numbers: string[];
  /** Where the page before and the page after start; null at the ends. */
  previous: number | null;
  next: number | null;
}

export function ticketNumbers(format: NumberFormat, from?: number): TicketPage {
  const [min, max, width, prefix] =
    format.kind === "range"
      ? [format.min, format.max, String(format.max).length, ""]
      : [1, 10 ** format.digits - 1, format.digits, format.prefix];
  const start = Math.min(max, Math.max(min, from ?? min));
  const count = Math.min(TICKETS_PER_PRINT, max - start + 1);
  return {
    numbers: Array.from(
      { length: count },
      (_, i) => prefix + String(start + i).padStart(width, "0"),
    ),
    previous: start > min ? Math.max(min, start - TICKETS_PER_PRINT) : null,
    next: start + count <= max ? start + count : null,
  };
}
