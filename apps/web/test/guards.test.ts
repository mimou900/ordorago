// @vitest-environment node
// Project rules that tests can enforce on every file (CLAUDE.md rules 5 and 8).
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { LIVE_LOCALES, LOCALES, WRITTEN_LOCALES, hasPictures } from "@ordorago/shared/locales";
import { darkTheme, lightTheme } from "@ordorago/shared/tokens";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { placeKey, placesOf } from "../src/site/markets";
import { flat, missing, problems, type Texts } from "../src/i18n/translate";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(join(root, path), "utf8");

function filesUnder(dir: string, ext: RegExp): string[] {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const path = join(dir, name);
    return statSync(join(root, path)).isDirectory()
      ? filesUnder(path, ext)
      : ext.test(name)
        ? [path]
        : [];
  });
}

const source = filesUnder("src", /\.(tsx?|css)$/).filter((f) => !/\.test\.tsx?$/.test(f));

describe("rule 8: lime only ever means READY", () => {
  // Files allowed to use lime: the logo's last O and the READY state (the customer page's
  // stylesheet holds its READY screen and "I'm coming" button)
  const allowed = ["src/components/Wordmark.tsx", "src/app/globals.css", "src/customer/styles.ts"];

  it("no other file uses the lime colour", () => {
    const offenders = source.filter(
      (f) =>
        !allowed.includes(relative(root, join(root, f)).replaceAll("\\", "/")) &&
        /signal-lime|#C8F031/i.test(read(f)),
    );
    expect(offenders).toEqual([]);
  });

  it("the website's lime offer accent stays on the offers (decision 54)", () => {
    const users = source
      .filter((f) => f.endsWith(".tsx") && /site-offer-/.test(read(f)))
      .map((f) => relative(root, join(root, f)).replaceAll("\\", "/"))
      .sort();
    expect(users).toEqual([
      "src/site/HomePage.tsx",
      "src/site/home/Closing.tsx",
      "src/site/home/Pricing.tsx",
    ]);
  });
});

describe("rule 5: right-to-left ready (logical CSS only)", () => {
  // Physical left/right utilities and properties break Arabic; use ms/me/ps/pe/start/end
  const physical =
    /(?<![\w-])(?:-?(?:ml|mr|pl|pr|left|right|border-l|border-r|rounded-l|rounded-r|rounded-tl|rounded-tr|rounded-bl|rounded-br|scroll-ml|scroll-mr)-|text-left\b|text-right\b|float-left\b|float-right\b)|(?:margin|padding|border)-(?:left|right)\s*:|(?<![\w-])(?:left|right)\s*:/;

  it("no physical left/right styling in source", () => {
    const offenders = source.flatMap((f) =>
      read(f)
        .split("\n")
        .map((line, i) => ({ f, i: i + 1, line }))
        .filter(({ line }) => physical.test(line))
        .map(({ f, i, line }) => `${f}:${i}: ${line.trim()}`),
    );
    expect(offenders).toEqual([]);
  });
});

describe("rule 5: every string goes through next-intl", () => {
  const messages = Object.fromEntries(
    WRITTEN_LOCALES.map((l) => [l, JSON.parse(read(`messages/${l}.json`)) as Texts]),
  );
  const english = messages.en as Texts;
  const keys = (obj: object, prefix = ""): string[] =>
    Object.entries(obj).flatMap(([k, v]) =>
      typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
    );
  const enKeys = keys(english).sort();

  it("there is a texts file for every language that is begun, and for no other", () => {
    expect(readdirSync(join(root, "messages")).sort()).toEqual(
      WRITTEN_LOCALES.map((l) => `${l}.json`).sort(),
    );
  });

  it.each(LIVE_LOCALES)("%s is live, so it has exactly the English keys", (locale) => {
    expect(keys(messages[locale] as Texts).sort()).toEqual(enKeys);
  });

  it.each(WRITTEN_LOCALES)("%s fills in the same things as English", (locale) => {
    const words = new Map(flat(english));
    const wrong = flat(messages[locale] as Texts).flatMap(([key, text]) => {
      const from = words.get(key);
      if (from === undefined) return [`${key}: not in English`];
      return problems(from, text, locale).map((why) => `${key}: ${why}`);
    });
    expect(wrong).toEqual([]);
  });

  it("nothing is missing where the list says there are pictures", () => {
    for (const l of LOCALES.filter(hasPictures)) {
      const files = [
        ...["", "how-"].flatMap((film) => [`film/${film}${l}.mp4`, `film/${film}${l}.webp`]),
        ...["phone-ready", "phone-preparing", "phone-coming"].map((s) => `screens/${l}/${s}.webp`),
        `share/${l}.jpg`,
      ];
      for (const f of files) expect(existsSync(join(root, "public/site", f)), f).toBe(true);
      expect(keys(english)).toContain(`site.home.surfaces.samples.${l}`);
    }
  });

  it("every country and city page has words of its own in every live language", () => {
    for (const locale of LIVE_LOCALES) {
      const words = new Map(flat(messages[locale] as Texts));
      const ledes = placesOf().map((place) => {
        const at = `site.restaurants.${placeKey(place)}`;
        for (const part of ["metaTitle", "title", "about"])
          expect(words.get(`${at}.${part}`), `${locale} ${at}.${part}`).toBeTruthy();
        return words.get(`${at}.about`);
      });
      expect(new Set(ledes).size, locale).toBe(ledes.length);
    }
  });

  it("the English file itself has nothing empty", () => {
    expect(missing(english, english)).toEqual([]);
  });

  it.each(LIVE_LOCALES)("every %s message is valid ICU and renders", (locale) => {
    const t = createTranslator({
      locale,
      messages: messages[locale] as never,
      onError: (error) => {
        throw error;
      },
    });
    const values = {
      language: "X",
      minutes: 15,
      email: "a@b.c",
      name: "N",
      number: "034",
      count: 2,
      time: "14:05",
      example: "034",
      seconds: 3,
      min: 1,
      max: 999,
      action: "READY",
      numbers: "034, 036",
      mode: "Order queue",
      when: "2 min ago",
      url: "ordorago.com/r/demqr234",
      days: 5,
      branch: "Vilnius",
      org: "Kepykla",
      inviter: "Anna",
      year: 2026,
      date: "14 December 2026",
      address: "Gedimino pr. 1, Vilnius",
      host: "Vercel Inc.",
      restaurant: "Kepykla",
      city: "Vilnius",
      contact: "a@b.c",
      volume: "100 to 300",
      price: 19,
      average: "4.3",
      now: 2,
      total: 3,
      languages: "Lietuvių, English",
      orders: 300,
      month: "€39",
      country: "LT",
      code: "+370",
      food: "kebab",
      done: 1,
      digits: "4821",
      share: 0.5,
      limit: 100,
      plan: "Pro",
      brand: "Visa",
      last4: "4242",
      ago: "2 min ago",
      what: "Kepykla",
      scanned: 2,
      ms: 40,
    };
    const inside = (words: unknown) => words;
    const tags = { strong: inside, b: inside, small: inside, was: inside, address: inside };
    for (const key of enKeys) {
      const text = t.rich(key as never, { ...values, ...tags } as never);
      expect(String(text).length, key).toBeGreaterThan(0);
    }
  });
});

describe("tokens", () => {
  // Hex case carries no meaning (Prettier lowercases it), so compare in lower case
  const css = read("src/app/globals.css").toLowerCase();
  const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

  it("the Tailwind theme uses exactly the shared brand colours", () => {
    const theme = css.slice(css.indexOf("@theme"), css.indexOf("@layer base"));
    for (const [name, hex] of Object.entries(darkTheme)) {
      expect(theme, name).toContain(`--color-${kebab(name)}: ${hex.toLowerCase()};`);
    }
  });

  it("light mode sets exactly the shared light colours that differ", () => {
    const start = css.indexOf("html:not(:has(.site-theme, .always-dark)) {");
    const block = css.slice(start, css.indexOf("}", start));
    const dark: Record<string, string> = darkTheme;
    for (const [name, hex] of Object.entries(lightTheme)) {
      if (hex === dark[name]) expect(block, name).not.toContain(`--color-${kebab(name)}:`);
      else expect(block, name).toContain(`--color-${kebab(name)}: ${hex.toLowerCase()};`);
    }
  });

  it("no page uses white or black: the theme has neither, so the class would do nothing", () => {
    const offenders = source.filter(
      (f) => f.endsWith(".tsx") && /\b(?:bg|text|border)-(?:white|black)\b/.test(read(f)),
    );
    expect(offenders).toEqual([]);
  });

  it("no page brings its own dark-only colour", () => {
    const pages = source.filter((f) => /^src.(app|components)/.test(f) && f.endsWith(".tsx"));
    // The printed stand is white paper in both modes
    const offenders = pages.filter((f) => !/stand/.test(f) && /-\[(#|rgba?\()/.test(read(f)));
    expect(offenders).toEqual([]);
  });
});
