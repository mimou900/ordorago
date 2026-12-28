// Adding a language, start to end (docs/languages.md). Run from the repo:
//   pnpm lang                    every language: how far it is, what it still needs
//   pnpm lang start de           begin German: its texts file, and "draft" in the list
//   pnpm lang sheet de           German for a translator, as a sheet for Excel or Google Sheets
//   pnpm lang sheet de --missing only what is not translated yet
//   pnpm lang read de file.csv   take the translator's sheet back, checked
//   pnpm lang live de            offer it to everyone; refused until every text is there
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { LANGUAGES, LOCALES, isLocale } from "@ordorago/shared/locales";
import { flat, fromSheet, missing, nested, problems, toSheet } from "../src/i18n/translate.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const at = (path) => resolve(root, path);
const LIST = at("../../packages/shared/src/locales.ts");
const file = (locale) => at(`messages/${locale}.json`);
const read = (locale) =>
  existsSync(file(locale)) ? JSON.parse(readFileSync(file(locale), "utf8")) : {};
const write = (locale, texts) => writeFileSync(file(locale), `${JSON.stringify(texts, null, 2)}\n`);
const stop = (why) => {
  console.error(why);
  process.exit(1);
};
const english = read("en");

function setStatus(locale, from, to) {
  const list = readFileSync(LIST, "utf8");
  const entry = new RegExp(`(\\n  ${locale}: \\{[^}]*?status: )"${from}"`);
  if (!entry.test(list)) stop(`${locale} is not "${from}" in packages/shared/src/locales.ts.`);
  writeFileSync(LIST, list.replace(entry, `$1"${to}"`));
}

/** Texts outside the messages files, and what is shown until they exist. */
function also(locale) {
  const has = (path, what) => what.test(readFileSync(at(path), "utf8"));
  const key = new RegExp(`\\n  ${locale}: \\{`);
  return [
    has("../api/src/mailer.ts", key) ? "" : "emails (apps/api/src/mailer.ts)",
    has("../../packages/shared/src/push.ts", key)
      ? ""
      : "phone alerts (packages/shared/src/push.ts)",
    LANGUAGES[locale].pictures ? "" : "website pictures and films (docs/languages.md)",
  ].filter(Boolean);
}

function overview() {
  const total = flat(english).length;
  for (const locale of LOCALES) {
    const { name, status } = LANGUAGES[locale];
    if (status === "planned") continue;
    const left = missing(english, read(locale)).length;
    const done = Math.floor(((total - left) / total) * 100);
    console.log(`${locale}  ${name}: ${status}, ${done}% of ${total} texts`);
    for (const what of also(locale)) console.log(`      in English for now: ${what}`);
  }
  const planned = LOCALES.filter((l) => LANGUAGES[l].status === "planned");
  console.log(`\nNot started: ${planned.join(" ")}\nBegin one with: pnpm lang start <code>`);
}

function start(locale) {
  setStatus(locale, "planned", "draft");
  if (!existsSync(file(locale))) write(locale, {});
  console.log(
    `${LANGUAGES[locale].name} is begun.\n` +
      `See it: LANGUAGE_FLAGS=${locale} in .env, then pnpm dev. All in English until translated.\n` +
      `Next: pnpm lang sheet ${locale}`,
  );
}

function sheet(locale, onlyMissing) {
  const own = new Map(flat(read(locale)));
  const rows = flat(english)
    .filter(([key]) => !onlyMissing || !own.get(key))
    .map(([key, text]) => [key, text, own.get(key) ?? ""]);
  mkdirSync(at("translations"), { recursive: true });
  const path = at(`translations/${locale}.csv`);
  writeFileSync(path, toSheet([["key", "English", LANGUAGES[locale].name], ...rows]));
  console.log(`${rows.length} texts in ${path}`);
}

function take(locale, path) {
  if (!path) stop("Which sheet? pnpm lang read de translations/de.csv");
  // pnpm runs this in apps/web; the path is from where the person typed it
  const source = resolve(process.env.INIT_CWD ?? process.cwd(), path);
  let csv = "";
  try {
    csv = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(source));
  } catch (error) {
    // Excel's plain "CSV" loses letters such as ü and ė
    stop(error instanceof TypeError ? 'Save the sheet again as "CSV UTF-8".' : error.message);
  }
  const rows = fromSheet(csv);
  const [head] = rows.splice(0, 1);
  if (head?.[0] !== "key" || head.length < 3)
    stop("The first line must be: key, English, language.");
  const words = new Map(flat(english));
  const own = new Map(flat(read(locale)));
  let taken = 0;
  let refused = 0;
  const refuse = (key, why) => {
    refused += 1;
    console.log(`  not taken  ${key}: ${why}`);
  };
  for (const [key, from, text] of rows) {
    if (!text) continue;
    const now = words.get(key);
    if (now === undefined) refuse(key, "no such text any more");
    else if (from.replaceAll("\r", "") !== now.trim())
      refuse(key, "the English changed since this sheet was made");
    else {
      const wrong = problems(now, text, locale);
      if (wrong.length > 0) refuse(key, wrong.join(", "));
      else {
        own.set(key, text.replaceAll("\r", ""));
        taken += 1;
      }
    }
  }
  write(locale, nested(english, own));
  console.log(
    `${taken} taken, ${refused} not, ${missing(english, read(locale)).length} still missing`,
  );
  if (refused > 0) process.exitCode = 1;
}

function live(locale) {
  const left = missing(english, read(locale));
  if (left.length > 0)
    stop(`${left.length} texts are missing, such as ${left.slice(0, 5).join(", ")}.`);
  const wrong = flat(read(locale)).filter(
    ([key, text]) => problems(new Map(flat(english)).get(key) ?? "", text, locale).length > 0,
  );
  if (wrong.length > 0) stop(`Broken texts: ${wrong.map(([key]) => key).join(", ")}`);
  setStatus(locale, "draft", "live");
  console.log(`${LANGUAGES[locale].name} goes live with the next release.`);
  console.log("Only after a native speaker has read it (CLAUDE.md rule 5).");
  for (const what of also(locale)) console.log(`  stays in English until written: ${what}`);
  console.log("  the iPhone app gets it with its next update (docs/languages.md)");
}

const [command, locale, ...rest] = process.argv.slice(2);
if (!command) overview();
else {
  const run = {
    start,
    live,
    sheet: (l) => sheet(l, rest.includes("--missing")),
    read: (l) => take(l, rest[0]),
  }[command];
  if (!run) stop(`Unknown: ${command}. See the top of apps/web/scripts/lang.mjs.`);
  if (!locale || !isLocale(locale))
    stop(
      `Which language? One of: ${LOCALES.join(" ")}. Another one is added to packages/shared/src/locales.ts first.`,
    );
  if (command !== "start" && LANGUAGES[locale].status === "planned")
    stop(`Begin it first: pnpm lang start ${locale}`);
  run(locale);
}
