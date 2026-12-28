// The work around a translation, without files or screens (scripts/lang.mjs does those): what is
// still missing, a sheet for a translator, and the checks on what comes back.

export type Texts = { [key: string]: string | Texts };

/** { a: { b: "x" } } as [["a.b", "x"]], in the file's own order. */
export const flat = (texts: Texts, prefix = ""): [key: string, text: string][] =>
  Object.entries(texts).flatMap(([key, value]) =>
    typeof value === "string"
      ? [[`${prefix}${key}`, value] as [string, string]]
      : flat(value, `${prefix}${key}.`),
  );

/** The English file's shape and order, with the texts we have. Untranslated ones are left out. */
export function nested(english: Texts, texts: ReadonlyMap<string, string>, prefix = ""): Texts {
  const out: Texts = {};
  for (const [key, value] of Object.entries(english)) {
    if (typeof value === "string") {
      const text = texts.get(`${prefix}${key}`);
      if (text) out[key] = text;
    } else {
      const inner = nested(value, texts, `${prefix}${key}.`);
      if (Object.keys(inner).length > 0) out[key] = inner;
    }
  }
  return out;
}

export const missing = (english: Texts, own: Texts) => {
  const have = new Map(flat(own));
  return flat(english)
    .map(([key]) => key)
    .filter((key) => !have.get(key));
};

interface Parts {
  /** What the app fills in: {count}, {price}, and the tags around words. */
  slots: Set<string>;
  /** How each is written: "count number", "count plural". Plain {count} is not listed. */
  kinds: Set<string>;
  /** Every {count, plural, ...}, with the forms it has. */
  plurals: Set<string>[];
}

/** Reads an ICU message. Throws on a brace or a tag that never closes. */
export function partsOf(message: string): Parts {
  const parts: Parts = { slots: new Set(), kinds: new Set(), plurals: [] };
  const open: string[] = [];
  for (const [whole, end, tag = ""] of message.matchAll(/<(\/?)(\w+)>/g)) {
    if (!end) {
      parts.slots.add(whole);
      open.push(tag);
    } else if (open.pop() !== tag) throw new Error(`${whole} closes nothing`);
  }
  if (open.length > 0) throw new Error(`<${open.at(-1)}> is never closed`);
  let at = 0;
  const until = (stop: RegExp) => {
    const from = at;
    while (at < message.length && !stop.test(message[at] as string)) at += 1;
    if (at >= message.length) throw new Error("a { is never closed");
    return message.slice(from, at).trim();
  };
  const text = (inside: boolean) => {
    while (at < message.length) {
      const c = message[at];
      if (c === "}") {
        if (inside) return;
        throw new Error("a } has no { before it");
      }
      if (c === "'" && /[{}]/.test(message[at + 1] ?? "")) {
        const end = message.indexOf("'", at + 2);
        at = end < 0 ? message.length : end + 1;
      } else if (c === "{") {
        at += 1;
        slot();
      } else at += 1;
    }
    if (inside) throw new Error("a { is never closed");
  };
  const slot = () => {
    const name = until(/[,}]/);
    parts.slots.add(`{${name}}`);
    if (message[at] === ",") {
      at += 1;
      const kind = until(/[,}]/);
      parts.kinds.add(`${name} ${kind}`);
      if (message[at] === "," && /^(plural|select|selectordinal)$/.test(kind)) {
        at += 1;
        const forms = new Set<string>();
        while (message[at] !== "}") {
          const form = until(/[{}]/);
          if (message[at] === "}") break;
          forms.add(form);
          at += 1;
          text(true);
          at += 1;
          while (/\s/.test(message[at] ?? "")) at += 1;
          if (at >= message.length) throw new Error("a { is never closed");
        }
        if (!forms.has("other")) throw new Error('the form "other" is missing');
        if (kind === "plural") parts.plurals.push(forms);
      } else until(/}/);
    }
    at += 1;
  };
  text(false);
  return parts;
}

/** What is wrong with a translation of `english`; empty when it is fine. */
export function problems(english: string, own: string, locale: string): string[] {
  let mine: Parts;
  try {
    mine = partsOf(own);
  } catch (error) {
    return [(error as Error).message];
  }
  const theirs = partsOf(english);
  const found: string[] = [];
  for (const slot of theirs.slots) if (!mine.slots.has(slot)) found.push(`${slot} is missing`);
  for (const slot of mine.slots) if (!theirs.slots.has(slot)) found.push(`${slot} is not known`);
  // A page may only know how to fill in what the English uses. A plain {count} always works, and a
  // word may change with a number where the English one does not ("ready": prête, prêtes)
  for (const kind of mine.kinds)
    if (!theirs.kinds.has(kind) && !theirs.kinds.has(kind.replace(/ plural$/, " number")))
      found.push(`{${kind.replace(" ", ", ")}} is written another way`);
  if (own.includes("\uFFFD")) found.push("a letter is damaged");
  // Polish counts 1, 2 and 5 differently. "many" is only for huge numbers in French and Spanish,
  // and "zero" or "two" fall back to "other", so only these are asked for
  const whole = [1, 2, 3, 5, 11, 21, 22, 25, 101];
  const rules = new Intl.PluralRules(locale);
  const needed = new Set(whole.map((n) => rules.select(n)));
  // {count, plural, =0 {Offline} other {# waiting}} only asks "none or some", in every language
  const counts = theirs.plurals.some((f) =>
    [...f].some((x) => x !== "other" && !x.startsWith("=")),
  );
  for (const forms of counts ? mine.plurals : [])
    for (const form of needed)
      if (!forms.has(form)) found.push(`the form "${form}" is missing (${locale} counts with it)`);
  return found;
}

// A sheet every translator can open: Excel and Google Sheets both read CSV. A text that starts
// like a formula gets an apostrophe, which is taken off again when the sheet comes back.
const cell = (text: string) =>
  `"${(/^[=+\-@']/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
const uncell = (text: string) => (/^'[=+\-@']/.test(text) ? text.slice(1) : text).trim();

export const toSheet = (rows: readonly (readonly string[])[]) =>
  `\uFEFF${rows.map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;

/** Reads a sheet back, saved with commas or (Excel in most of Europe) with semicolons. */
export function fromSheet(csv: string): string[][] {
  const text = csv.replace(/^\uFEFF/, "");
  const comma = /^(?:"[^"]*"|[^,;"\r\n]*)([,;])/.exec(text)?.[1] ?? ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  const endCell = () => {
    row.push(uncell(value));
    value = "";
  };
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i] as string;
    if (quoted) {
      if (c !== '"') value += c;
      else if (text[i + 1] === '"') {
        value += '"';
        i += 1;
      } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === comma) endCell();
    else if (c === "\n") {
      endCell();
      rows.push(row);
      row = [];
    } else if (c !== "\r") value += c;
  }
  if (value || row.length > 0) {
    endCell();
    rows.push(row);
  }
  return rows;
}
