// A phone number the way people write it, turned into the one way a phone can dial it. Spaces,
// dashes, brackets, 00 instead of + and the 0 dialled at home are never a mistake: we take them out.
import { PHONE_RULES, type PhoneRules } from "./phone-rules";

export type PhoneCountry = keyof typeof PHONE_RULES;
export const PHONE_COUNTRIES = Object.keys(PHONE_RULES) as PhoneCountry[];
export const isPhoneCountry = (code: string): code is PhoneCountry =>
  Object.hasOwn(PHONE_RULES, code);

const rules = (country: PhoneCountry): PhoneRules => PHONE_RULES[country];
export const callingCode = (country: PhoneCountry) => rules(country)[0];
export const phoneExample = (country: PhoneCountry) => rules(country)[5] ?? "";

/** Several countries share these codes: the biggest one, unless the number says otherwise. */
const MAIN: Partial<Record<string, PhoneCountry>> = {
  "1": "US",
  "7": "RU",
  "39": "IT",
  "44": "GB",
  "47": "NO",
  "61": "AU",
  "212": "MA",
  "262": "RE",
  "358": "FI",
  "590": "GP",
  "599": "CW",
};

export type PhoneProblem = "empty" | "letters" | "short" | "long" | "wrong";
export type Phone =
  { ok: true; country: PhoneCountry; e164: string } | { ok: false; problem: PhoneProblem };

/** Digits of any script, full-width ones too, as 0-9. */
const plainDigits = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0));

const looksRight = (country: PhoneCountry, digits: string) => {
  const [, pattern, lengths] = rules(country);
  return lengths.includes(digits.length) && new RegExp(`^(?:${pattern})$`).test(digits);
};

/** The number after the country's code: as typed, or without the 0 dialled at home. */
function national(country: PhoneCountry, digits: string): string | null {
  if (looksRight(country, digits)) return digits;
  const [, , , prefix, stands] = rules(country);
  const found = prefix ? new RegExp(`^(?:${prefix})`).exec(digits) : null;
  if (!found) return null;
  const rest = digits.slice(found[0].length);
  const without =
    stands && found.at(-1)
      ? stands.replace(/\$(\d)/g, (_, i: string) => found[Number(i)] ?? "") + rest
      : rest;
  return looksRight(country, without) ? without : null;
}

/** The countries a number with its code can belong to, the likeliest first. */
function withCode(digits: string, chosen: PhoneCountry): PhoneCountry[] {
  const found = PHONE_COUNTRIES.filter((c) => digits.startsWith(callingCode(c)));
  const first = (c: PhoneCountry) => (c === chosen ? 0 : MAIN[callingCode(c)] === c ? 1 : 2);
  return found.sort((a, b) => first(a) - first(b));
}

const good = (country: PhoneCountry, digits: string): Phone => ({
  ok: true,
  country,
  e164: `+${callingCode(country)}${digits}`,
});

/** What someone typed next to the chosen country. A number with another code changes the country. */
export function readPhone(typed: string, chosen: PhoneCountry): Phone {
  const text = plainDigits(typed).trim();
  if (!text) return { ok: false, problem: "empty" };
  if (/\p{L}/u.test(text)) return { ok: false, problem: "letters" };
  const international = /^\D*(\+|00)/.test(text);
  const digits = text.replace(/\D/g, "").replace(/^00/, "");
  if (!digits) return { ok: false, problem: "empty" };

  let country = chosen;
  let rest = digits;
  if (international) {
    const countries = withCode(digits, chosen);
    for (const c of countries) {
      const number = national(c, digits.slice(callingCode(c).length));
      if (number) return good(c, number);
    }
    if (!countries[0]) return { ok: false, problem: "wrong" };
    country = countries[0];
    rest = digits.slice(callingCode(country).length);
  } else {
    const number = national(chosen, digits);
    if (number) return good(chosen, number);
    // "370 612 34567": the code without its +
    if (digits.startsWith(callingCode(chosen))) {
      const after = national(chosen, digits.slice(callingCode(chosen).length));
      if (after) return good(chosen, after);
    }
  }
  const lengths = rules(country)[2];
  const [, , , prefix] = rules(country);
  // The 0 dialled at home is not one of the digits we count
  const counted = prefix ? rest.replace(new RegExp(`^(?:${prefix})`), "") : rest;
  if (counted.length < Math.min(...lengths)) return { ok: false, problem: "short" };
  if (counted.length > Math.max(...lengths)) return { ok: false, problem: "long" };
  return { ok: false, problem: "wrong" };
}

/** The country a number starts to belong to, while it is typed: "+33…" is France at once. */
export function countryOfCode(typed: string, chosen: PhoneCountry): PhoneCountry | null {
  const text = plainDigits(typed).trim();
  if (!/^(\+|00)/.test(text)) return null;
  const digits = text.replace(/\D/g, "").replace(/^00/, "");
  return withCode(digits, chosen)[0] ?? null;
}

/** "+370 612 34567" next to a "+370" button is "612 34567": the code is said once. */
export function withoutCode(typed: string, country: PhoneCountry): string {
  const code = callingCode(country);
  const start = new RegExp(`^[^\\d+]*(?:\\+|00)\\s*${[...code].join("\\s*")}[^\\d(]*`);
  return typed.normalize("NFKC").replace(start, "").trim();
}
