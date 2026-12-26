import { describe, expect, it } from "vitest";
import { searchUrl, suggestionsFrom } from "./address-search";

const answer = (...properties: object[]) => ({
  type: "FeatureCollection",
  features: properties.map((p) => ({ type: "Feature", properties: p })),
});
const house = {
  type: "house",
  name: "LKMA",
  street: "Pilies g.",
  housenumber: "8",
  city: "Vilnius",
  postcode: "01403",
  countrycode: "LT",
};

describe("suggestionsFrom", () => {
  it("writes a house the way its country does", () => {
    expect(suggestionsFrom(answer(house), "pilies 8", "LT")).toEqual([
      {
        street: "Pilies g. 8",
        town: "01403 Vilnius",
        address: "Pilies g. 8, 01403 Vilnius",
        city: null,
      },
    ]);
    const rivoli = {
      ...house,
      street: "Rue de Rivoli",
      city: "Paris",
      postcode: "75004",
      countrycode: "FR",
    };
    expect(suggestionsFrom(answer(rivoli), "8 rue", "FR")[0]?.address).toBe(
      "8 Rue de Rivoli, 75004 Paris",
    );
    const downing = {
      ...house,
      housenumber: "10",
      street: "Downing Street",
      city: "London",
      postcode: "SW1A 2AA",
      countrycode: "GB",
    };
    expect(suggestionsFrom(answer(downing), "10 down", "GB")[0]?.address).toBe(
      "10 Downing Street, London SW1A 2AA",
    );
  });

  const street = {
    type: "street",
    name: "Gedimino pr.",
    city: "Vilnius",
    postcode: "01103",
    countrycode: "LT",
  };
  it("offers a street once, waiting for its number", () => {
    const list = suggestionsFrom(
      answer(street, { ...street, postcode: "01104" }),
      "gedimino",
      "LT",
    );
    expect(list).toEqual([
      { street: "Gedimino pr.", town: "Vilnius", address: "Gedimino pr. ", city: "Vilnius" },
    ]);
  });

  it("keeps the number they typed when the map doesn't have that house", () => {
    expect(suggestionsFrom(answer(street), "gedimino pr 9a", "LT")[0]?.address).toBe(
      "Gedimino pr. 9a, Vilnius",
    );
  });

  it("never shows an address of another country", () => {
    expect(suggestionsFrom(answer(house, street), "pilies 8", "FR")).toEqual([]);
  });

  it.each([null, "no", {}, { features: "x" }, answer({}, { type: "house", city: "Vilnius" })])(
    "leaves out what it can't read: %j",
    (body) => {
      expect(suggestionsFrom(body, "gedimino", "LT")).toEqual([]);
    },
  );
});

describe("searchUrl", () => {
  it("asks only for the chosen country, near the visitor when we know where", () => {
    const url = new URL(
      searchUrl("https://maps.test/api/", "Pilies g. 8", "LT", { lat: 54.7, lon: 25.3 }),
    );
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      q: "Pilies g. 8",
      countrycode: "LT",
      lat: "54.7",
      lon: "25.3",
    });
    expect(url.searchParams.getAll("layer")).toEqual(["house", "street"]);
    expect(searchUrl("https://maps.test/api/", "a", "FR", null)).not.toContain("lat");
  });
});
