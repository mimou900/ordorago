import { describe, expect, it } from "vitest";
import { overEnglish } from "./messages";
import { flat, fromSheet, missing, nested, partsOf, problems, toSheet } from "./translate";

const english = { a: { x: "One", y: "Two" }, b: "Three" };

describe("a language that is being written", () => {
  it("shows English where nothing is translated yet", () => {
    expect(overEnglish(english, { a: { y: "Zwei" }, old: "gone" })).toEqual({
      a: { x: "One", y: "Zwei" },
      b: "Three",
    });
    expect(overEnglish(english, {})).toEqual(english);
  });

  it("knows what is missing, and keeps the English file's order", () => {
    expect(missing(english, { a: { y: "Zwei" } })).toEqual(["a.x", "b"]);
    const back = nested(
      english,
      new Map([
        ["b", "Drei"],
        ["a.x", "Eins"],
        ["unknown", "?"],
      ]),
    );
    expect(JSON.stringify(back)).toBe('{"a":{"x":"Eins"},"b":"Drei"}');
    expect(flat(back)).toHaveLength(2);
  });
});

describe("the checks on a translation", () => {
  it("wants the same things filled in", () => {
    expect(problems("Order {number}", "Bestellung {number}", "de")).toEqual([]);
    expect(problems("Order {number}", "Bestellung {nummer}", "de")).toEqual([
      "{number} is missing",
      "{nummer} is not known",
    ]);
    expect(problems("then <b>{price}</b>", "dann {price}", "de")).toEqual(["<b> is missing"]);
  });

  it("finds a tag that is not closed, and a slot written another way", () => {
    expect(problems("<b>this</b>", "<b>das", "de")).toEqual(["<b> is never closed"]);
    expect(problems("<b>this</b>", "<b>das</c>", "de")).toEqual(["</c> closes nothing"]);
    expect(problems("{count} left", "{count, number} übrig", "de")).toEqual([
      "{count, number} is written another way",
    ]);
    expect(problems("{count, number} left", "{count} übrig", "de")).toEqual([]);
    const ready = "{count, number} {count, plural, one {prête} other {prêtes}}";
    expect(problems("{count, number} ready", ready, "fr")).toEqual([]);
    expect(problems("Menu", "Men\uFFFD", "de")).toEqual(["a letter is damaged"]);
  });

  it("wants every way the language counts", () => {
    const en = "{count, plural, one {# order} other {# orders}}";
    expect(problems(en, "{count, plural, one {# Auftrag} other {# Aufträge}}", "de")).toEqual([]);
    expect(problems(en, "{count, plural, one {# a} other {# b}}", "pl")).toEqual([
      'the form "few" is missing (pl counts with it)',
      'the form "many" is missing (pl counts with it)',
    ]);
    const none = "{count, plural, =0 {Offline} other {# waiting}}";
    expect(problems(none, "{count, plural, =0 {Offline} other {# czeka}}", "pl")).toEqual([]);
    expect(problems(en, "{count, plural, one {# a}}", "de")[0]).toContain('"other"');
  });

  it("finds a broken brace, and lets quoted ones be", () => {
    expect(problems("Hi {name}", "Hallo {name", "de")).toEqual(["a { is never closed"]);
    expect(problems("Hi {name}", "Hallo name}", "de")).toEqual(["a } has no { before it"]);
    expect(partsOf("It's '{'name'}' {a, number, percent}").slots).toEqual(new Set(["{a}"]));
  });
});

describe("the translator's sheet", () => {
  const rows = [
    ["key", "English", "Deutsch"],
    ["a", 'Say "hi", twice\nplease', ""],
    ["b", "+{count} free", "-5"],
  ];
  it("comes back as it left, and starts no formula", () => {
    expect(toSheet(rows)).toContain(`"'+{count} free"`);
    expect(fromSheet(toSheet(rows))).toEqual(rows);
  });

  it("reads Excel's semicolons too", () => {
    expect(fromSheet('key;English;Deutsch\r\na;"One; two";Eins, zwei')).toEqual([
      ["key", "English", "Deutsch"],
      ["a", "One; two", "Eins, zwei"],
    ]);
  });
});
