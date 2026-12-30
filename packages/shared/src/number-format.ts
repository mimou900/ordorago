// Order numbers as the customer types them on Connect, checked against the branch's format
// (decision 9). Every spelling of one number normalises to the same canonical string, so
// all phones that type it follow one shared order.

export type NumberFormat =
  { kind: "range"; min: number; max: number } | { kind: "prefix"; prefix: string; digits: number };

export type ParseError = "empty" | "too_long" | "not_a_number" | "out_of_range" | "wrong_prefix";

export type ParseResult = { ok: true; number: string } | { ok: false; error: ParseError };

const MAX_INPUT_LENGTH = 64;
const ONLY_DIGITS = /^\d+$/;

/** Arabic-Indic (U+0660..) and Eastern Arabic-Indic (U+06F0..) digits to ASCII. */
function toAsciiDigits(text: string) {
  return text.replace(/[\u{0660}-\u{0669}\u{06F0}-\u{06F9}]/gu, (d) =>
    String((d.charCodeAt(0) & 0xf) % 10),
  );
}

/** Full-width forms to ASCII, upper case, and drop spaces and "#". */
function normalise(input: string) {
  return toAsciiDigits(input.normalize("NFKC")).toUpperCase().replace(/[\s#]/g, "");
}

/** Checks that `digits` is a number in [min, max] and pads it to `width`. */
function inRange(digits: string, min: number, max: number, width: number): ParseResult {
  if (!ONLY_DIGITS.test(digits)) return { ok: false, error: "not_a_number" };
  const value = Number(digits);
  if (value < min || value > max) return { ok: false, error: "out_of_range" };
  return { ok: true, number: String(value).padStart(width, "0") };
}

export function parseOrderNumber(input: string, format: NumberFormat): ParseResult {
  if (input.length > MAX_INPUT_LENGTH) return { ok: false, error: "too_long" };
  const text = normalise(input);
  if (text === "") return { ok: false, error: "empty" };

  if (format.kind === "range") {
    return inRange(text, format.min, format.max, String(format.max).length);
  }

  // "A-34" is a common way to print prefixed numbers; a dash means nothing in a range
  const prefixed = text.replace(/-/g, "");
  const prefix = format.prefix.toUpperCase();
  const digits = prefixed.startsWith(prefix) ? prefixed.slice(prefix.length) : prefixed;
  if (digits === prefixed && !ONLY_DIGITS.test(prefixed)) {
    return { ok: false, error: "wrong_prefix" };
  }
  const result = inRange(digits, 0, 10 ** format.digits - 1, format.digits);
  return result.ok ? { ok: true, number: prefix + result.number } : result;
}

/** How many different numbers a format has. */
export const numbersIn = (format: NumberFormat): number =>
  format.kind === "range" ? format.max - Math.max(1, format.min) + 1 : 10 ** format.digits - 1;

/**
 * The number ORDORAGO gives the next order (order QR screen, `orderQr: "auto"`): the one
 * after `last`, skipping numbers in `taken` (still open), and back to the first after the
 * highest. Null when every number is taken. Zero is never given out: it reads as "no number".
 */
export function nextOrderNumber(
  format: NumberFormat,
  last: string | null,
  taken: ReadonlySet<string>,
): string | null {
  const prefix = format.kind === "prefix" ? format.prefix.toUpperCase() : "";
  const low = format.kind === "range" ? Math.max(1, format.min) : 1;
  const high = format.kind === "range" ? format.max : 10 ** format.digits - 1;
  const width = format.kind === "range" ? String(format.max).length : format.digits;
  const parsed = last === null ? null : parseOrderNumber(last, format);
  let value = parsed?.ok ? Number(parsed.number.slice(prefix.length)) : low - 1;
  // One try more than there are taken numbers always meets a free one, if there is any
  const tries = Math.min(high - low + 1, taken.size + 1);
  for (let i = 0; i < tries; i += 1) {
    value = value >= low - 1 && value < high ? value + 1 : low;
    const number = prefix + String(value).padStart(width, "0");
    if (!taken.has(number)) return number;
  }
  return null;
}
