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
