import { expect, it } from "vitest";
import { checksOf } from "./checks";
import type { ToCheck } from "./types";

const org: ToCheck = {
  id: "1",
  name: "Bella & Co",
  country: "LT",
  look: null,
  address: "Pilies g. 3, Vilnius",
  websiteUrl: "https://bella.example",
  phone: "+370 600 11111",
  companyNumber: "LT123456789",
  submittedAt: null,
  owners: [],
  earlier: null,
  similar: null,
  newOwner: false,
  fix: [],
};
const odd = (change: Partial<ToCheck>) =>
  checksOf({ ...org, ...change })
    .filter((c) => !c.good)
    .map((c) => `${c.id}:${c.note}`);

it("sees what does not look right", () => {
  expect(odd({})).toEqual([]);
  expect(odd({ companyNumber: null })).toEqual(["company:none"]);
  expect(odd({ companyNumber: "12345" })).toEqual(["company:odd"]);
  expect(odd({ websiteUrl: "https://maps.app.goo.gl/x" })).toEqual(["website:map"]);
  expect(odd({ phone: "0033 612345678" })).toEqual(["phone:abroad"]);
  expect(odd({ phone: "8 600 11111" })).toEqual([]);
  expect(odd({ earlier: "Bella" })).toEqual(["trial:earlier"]);
  expect(odd({ earlier: "Bella", newOwner: true })).toEqual(["trial:newOwner"]);
  expect(odd({ similar: "Bella" })).toEqual(["trial:similar"]);
});

it("knows a real French number from a made-up one", () => {
  const fr = { country: "FR", phone: "+33612345678" };
  for (const good of ["732 829 320", "FR44732829320", "73282932000074"]) {
    expect(odd({ ...fr, companyNumber: good }), good).toEqual([]);
  }
  expect(odd({ ...fr, companyNumber: "732 829 321" })).toEqual(["company:odd"]);
});

it("links only to safe places, with what was typed as plain text", () => {
  const links = checksOf({ ...org, websiteUrl: "javascript:alert(1)", phone: "+370;600" });
  expect(links.find((c) => c.id === "website")?.href).toBeNull();
  expect(links.find((c) => c.id === "phone")?.href).toBe("tel:+370600");
  expect(links.find((c) => c.id === "address")?.href).toContain("Bella%20%26%20Co");
});
