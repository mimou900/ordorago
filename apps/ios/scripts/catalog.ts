// Turns the web's ICU messages (next-intl) into an Apple String Catalog, and the brand
// tokens into SwiftUI colours, so the iPhone shows the same words and colours as the web
// (rules 5 and 8). Only the forms the texts actually use are converted: plain text, named
// fields and a whole-message plural. Anything else stops the script instead of being
// guessed.

type Part =
  | { kind: "text"; value: string }
  | { kind: "field"; name: string }
  | { kind: "plural"; name: string; branches: Record<string, BranchPart[]> };
type BranchPart = { kind: "text"; value: string } | { kind: "count" };

const PLURAL_CATEGORIES = new Set(["zero", "one", "two", "few", "many", "other"]);

/** Reads one ICU message into parts. */
function parse(message: string): Part[] {
  const parts: Part[] = [];
  let text = "";
  let i = 0;
  const flush = () => {
    if (text) parts.push({ kind: "text", value: text });
    text = "";
  };
  while (i < message.length) {
    const ch = message.charAt(i);
    if (ch === "'") {
      const [literal, next] = apostrophe(message, i, false);
      text += literal;
      i = next;
    } else if (ch === "{") {
      const end = closing(message, i);
      const inner = message.slice(i + 1, end);
      const comma = inner.indexOf(",");
      if (comma === -1) {
        flush();
        parts.push({ kind: "field", name: inner.trim() });
      } else {
        const name = inner.slice(0, comma).trim();
        const rest = inner.slice(comma + 1);
        const type = rest.split(",")[0]?.trim() ?? "";
        if (type !== "plural") throw new Error(`"${type}" is not supported: ${message}`);
        if (i !== 0 || end !== message.length - 1) {
          throw new Error(`A plural must be the whole message: ${message}`);
        }
        parts.push({
          kind: "plural",
          name,
          branches: branches(rest.slice(rest.indexOf(",") + 1), message),
        });
      }
      i = end + 1;
    } else if (ch === "}") {
      throw new Error(`Unmatched "}": ${message}`);
    } else {
      text += ch;
      i += 1;
    }
  }
  flush();
  return parts;
}

/** An apostrophe: `''` is one apostrophe; quoting syntax characters isn't supported. */
function apostrophe(message: string, i: number, inPlural: boolean): [string, number] {
  const next = message.charAt(i + 1);
  if (next === "'") return ["'", i + 2];
  if (next === "{" || next === "}" || (inPlural && next === "#")) {
    throw new Error(`ICU quoted text is not supported: ${message}`);
  }
  return ["'", i + 1];
}

/** Index of the "}" that closes the "{" at `start`. */
function closing(message: string, start: number): number {
  let depth = 0;
  for (let i = start; i < message.length; i += 1) {
    const ch = message.charAt(i);
    if (ch === "{") depth += 1;
    if (ch === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  throw new Error(`An unclosed "{": ${message}`);
}

function branches(source: string, message: string): Record<string, BranchPart[]> {
  const result: Record<string, BranchPart[]> = {};
  let i = 0;
  while (i < source.length) {
    if (/\s/.test(source.charAt(i))) {
      i += 1;
      continue;
    }
    const open = source.indexOf("{", i);
    if (open === -1) throw new Error(`A plural branch has no text: ${message}`);
    const category = source.slice(i, open).trim();
    if (!PLURAL_CATEGORIES.has(category)) {
      throw new Error(`Plural case "${category}" is not supported: ${message}`);
    }
    const end = closing(source, open);
    result[category] = branch(source.slice(open + 1, end), message);
    i = end + 1;
  }
  if (!result["other"]) throw new Error(`A plural needs an "other" case: ${message}`);
  return result;
}

function branch(source: string, message: string): BranchPart[] {
  const parts: BranchPart[] = [];
  let text = "";
  let i = 0;
  while (i < source.length) {
    const ch = source.charAt(i);
    if (ch === "'") {
      const [literal, next] = apostrophe(source, i, true);
      text += literal;
      i = next;
    } else if (ch === "#") {
      if (text) parts.push({ kind: "text", value: text });
      text = "";
      parts.push({ kind: "count" });
      i += 1;
    } else if (ch === "{" || ch === "}") {
      throw new Error(`Fields inside a plural are not supported: ${message}`);
    } else {
      text += ch;
      i += 1;
    }
  }
  if (text) parts.push({ kind: "text", value: text });
  return parts;
}

/** The field names of a message, in order of first use. */
export function fieldNames(message: string): string[] {
  const names = parse(message).flatMap((part) => (part.kind === "text" ? [] : [part.name]));
  return [...new Set(names)];
}

export type Format =
  { kind: "text"; value: string } | { kind: "plural"; value: Record<string, string> };

const escape = (text: string) => text.replaceAll("%", "%%");

/**
 * One ICU message as an Apple format string. Fields become numbered (`%1$@`) in the
 * order the English text uses them, so a translation may reorder them safely.
 */
export function toFormat(message: string, order: readonly string[]): Format {
  const position = (name: string) => {
    const index = order.indexOf(name);
    if (index === -1) throw new Error(`Unknown field "${name}": ${message}`);
    return index + 1;
  };
  const parts = parse(message);
  const plural = parts.find((part) => part.kind === "plural");
  if (plural) {
    const n = position(plural.name);
    const value: Record<string, string> = {};
    for (const [category, items] of Object.entries(plural.branches)) {
      value[category] = items
        .map((item) => (item.kind === "count" ? `%${n}$lld` : escape(item.value)))
        .join("");
    }
    return { kind: "plural", value };
  }
  const value = parts
    .map((part) => (part.kind === "text" ? escape(part.value) : `%${position(part.name)}$@`))
    .join("");
  return { kind: "text", value };
}

type Messages = { [key: string]: string | Messages };
type StringUnit = { stringUnit: { state: "translated"; value: string } };
type Localization = StringUnit | { variations: { plural: Record<string, StringUnit> } };
export type Catalog = {
  sourceLanguage: "en";
  strings: Record<
    string,
    { extractionState: "manual"; localizations: Record<string, Localization> }
  >;
  version: "1.0";
};

function flatten(messages: Messages, prefix = ""): Map<string, string> {
  const flat = new Map<string, string>();
  for (const [key, value] of Object.entries(messages)) {
    if (typeof value === "string") flat.set(prefix + key, value);
    else for (const [k, v] of flatten(value, `${prefix}${key}.`)) flat.set(k, v);
  }
  return flat;
}

const unit = (value: string): StringUnit => ({ stringUnit: { state: "translated", value } });

function localization(format: Format): Localization {
  if (format.kind === "text") return unit(format.value);
  const plural: Record<string, StringUnit> = {};
  for (const [category, value] of Object.entries(format.value)) plural[category] = unit(value);
  return { variations: { plural } };
}

/**
 * The String Catalog: one key per English text, with every language's translation. A
 * missing translation is left out, so iOS shows the English text, as next-intl does.
 */
export function buildCatalog(byLocale: { en: Messages } & Record<string, Messages>): Catalog {
  const english = flatten(byLocale.en);
  const others = Object.keys(byLocale)
    .filter((locale) => locale !== "en")
    .sort()
    .map((locale) => [locale, flatten(byLocale[locale] ?? {})] as const);
  const strings: Catalog["strings"] = {};
  for (const [key, source] of english) {
    const order = fieldNames(source);
    const sourceFormat = toFormat(source, order);
    const localizations: Record<string, Localization> = { en: localization(sourceFormat) };
    for (const [locale, messages] of others) {
      const translated = messages.get(key);
      if (translated === undefined) continue;
      const names = fieldNames(translated);
      const sameFields = names.length === order.length && names.every((n) => order.includes(n));
      const format = sameFields ? toFormat(translated, order) : null;
      if (!format || format.kind !== sourceFormat.kind) {
        throw new Error(`${locale}: "${key}" doesn't use the same fields as English`);
      }
      localizations[locale] = localization(format);
    }
    strings[key] = { extractionState: "manual", localizations };
  }
  return { sourceLanguage: "en", strings, version: "1.0" };
}

/** The brand colours as a SwiftUI file. */
export function brandSwift(colors: Record<string, string>): string {
  const lines = Object.entries(colors).map(([name, hex]) => {
    if (!/^#[0-9A-Fa-f]{6}$/.test(hex)) throw new Error(`Colour token "${name}" isn't #RRGGBB`);
    return `  public static let ${name} = Color(hex: 0x${hex.slice(1).toUpperCase()})`;
  });
  return [
    "// Generated by apps/ios/scripts/generate.ts from packages/shared/src/tokens.ts.",
    "// Don't edit: change the token there, then run `pnpm --filter @ordorago/ios generate`.",
    "import SwiftUI",
    "",
    "/// The brand colours (rule 8). Lime only ever means READY.",
    "public enum Brand {",
    ...lines,
    "}",
    "",
    "extension Color {",
    "  fileprivate init(hex: UInt32) {",
    "    self.init(",
    "      .sRGB,",
    "      red: Double((hex >> 16) & 0xFF) / 255,",
    "      green: Double((hex >> 8) & 0xFF) / 255,",
    "      blue: Double(hex & 0xFF) / 255",
    "    )",
    "  }",
    "}",
    "",
  ].join("\n");
}

/** The full app's Info.plist texts: today only the camera prompt of its QR scanner. */
export function infoPlistCatalog(byLocale: Record<string, { customer: Messages }>) {
  const localizations: Record<string, { stringUnit: { state: string; value: string } }> = {};
  for (const [locale, { customer }] of Object.entries(byLocale)) {
    const value = flatten(customer, "customer.").get("customer.app.cameraReason");
    if (!value) throw new Error(`customer.app.cameraReason is missing in ${locale}`);
    if (fieldNames(value).length) throw new Error("The camera prompt can't have fields");
    localizations[locale] = { stringUnit: { state: "translated", value } };
  }
  return {
    sourceLanguage: "en",
    strings: { NSCameraUsageDescription: { localizations } },
    version: "1.0",
  };
}

/**
 * The colours that change between light and dark mode, for the app's own screens. The order
 * card and READY use `Brand`, which never changes.
 */
export function lookSwift(dark: Record<string, string>, light: Record<string, string>): string {
  const hex = (name: string, value: string | undefined) => {
    if (!value || !/^#[0-9A-Fa-f]{6}$/.test(value)) {
      throw new Error(`Colour token "${name}" isn't #RRGGBB`);
    }
    return `0x${value.slice(1).toUpperCase()}`;
  };
  const lines = Object.entries(dark)
    .filter(([name, value]) => light[name] !== value)
    .map(
      ([name, value]) =>
        `  public static let ${name} = Color(dark: ${hex(name, value)}, light: ${hex(name, light[name])})`,
    );
  return [
    "// Generated by apps/ios/scripts/generate.ts from packages/shared/src/tokens.ts.",
    "// Don't edit: change the token there, then run `pnpm --filter @ordorago/ios generate`.",
    "import SwiftUI",
    "",
    "#if canImport(UIKit)",
    "  import UIKit",
    "#endif",
    "",
    "/// The colours that follow the phone's light or dark setting. In light mode Ink and Pearl",
    "/// trade places, as on the web.",
    "public enum Look {",
    ...lines,
    "}",
    "",
    "extension Color {",
    "  fileprivate init(dark: UInt32, light: UInt32) {",
    "    #if canImport(UIKit)",
    "      self.init(",
    "        uiColor: UIColor { traits in",
    "          let hex = traits.userInterfaceStyle == .light ? light : dark",
    "          return UIColor(",
    "            red: CGFloat((hex >> 16) & 0xFF) / 255,",
    "            green: CGFloat((hex >> 8) & 0xFF) / 255,",
    "            blue: CGFloat(hex & 0xFF) / 255,",
    "            alpha: 1)",
    "        })",
    "    #else",
    "      // The package's tests run on a Mac without UIKit",
    "      self.init(",
    "        .sRGB,",
    "        red: Double((dark >> 16) & 0xFF) / 255,",
    "        green: Double((dark >> 8) & 0xFF) / 255,",
    "        blue: Double(dark & 0xFF) / 255)",
    "    #endif",
    "  }",
    "}",
    "",
  ].join("\n");
}
