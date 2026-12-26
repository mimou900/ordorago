// Address suggestions while the owner types, from Photon (OpenStreetMap data, run by komoot in
// Germany; no account, no key). Only on while ADDRESS_SEARCH_URL is set. It is a help and never a
// gate: when it is slow, down or doesn't know a street, the typed address is as good.
import type { Country } from "./setup";

export interface Suggestion {
  /** The first line: the street and its number. */
  street: string;
  /** The second line: the postcode and the town. */
  town: string;
  /** What goes into the box when it is picked. */
  address: string;
  /** A street without its number: they still have to type it. */
  city: string | null;
}
export interface Near {
  lat: number;
  lon: number;
}

/** "10 Downing Street" there, "Pilies g. 8" everywhere else. */
const NUMBER_FIRST: ReadonlySet<Country> = new Set([
  "FR",
  "MC",
  "LU",
  "GB",
  "IE",
  "IM",
  "JE",
  "GG",
  "GI",
  "MT",
]);
/** "London SW1A 2AA" there, "01124 Vilnius" everywhere else. */
const POSTCODE_LAST: ReadonlySet<Country> = new Set(["GB", "IE", "IM", "JE", "GG", "GI", "MT"]);

export const MIN_LETTERS = 3;
const MOST = 5;

export function searchUrl(base: string, typed: string, country: Country, near: Near | null) {
  const url = new URL(base);
  const set = (k: string, v: string) => url.searchParams.append(k, v);
  set("q", typed);
  set("limit", "12");
  set("lang", "default");
  set("countrycode", country);
  set("layer", "house");
  set("layer", "street");
  if (near) {
    set("lat", String(near.lat));
    set("lon", String(near.lon));
    set("zoom", "11");
  }
  return url.toString();
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** The service's answer as lines to pick from. Anything unexpected in it is left out. */
export function suggestionsFrom(answer: unknown, typed: string, country: Country): Suggestion[] {
  const features = (answer as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) return [];
  // "Gedimino pr. 9a" when the map has the street but not that house
  const typedNumber = /(?:^|\s)(\d{1,4}\s?\p{L}?)(?=$|[\s,])/u.exec(typed)?.[1]?.trim() ?? "";
  const found = new Map<string, Suggestion>();
  for (const feature of features) {
    const p = ((feature as { properties?: unknown } | null)?.properties ?? {}) as Record<
      string,
      unknown
    >;
    // Only the chosen country, whatever the service sends
    if (p.countrycode !== country) continue;
    const isStreet = p.type === "street";
    const street = isStreet ? text(p.name) : text(p.street);
    const city = text(p.city) || text(p.county);
    if (!street || !city) continue;
    const number = isStreet ? typedNumber : text(p.housenumber);
    if (!isStreet && !number) continue;
    const line = !number
      ? street
      : NUMBER_FIRST.has(country)
        ? `${number} ${street}`
        : `${street} ${number}`;
    // A long street has many postcodes: we don't guess which one is theirs
    const postcode = isStreet ? "" : text(p.postcode);
    const town = (POSTCODE_LAST.has(country) ? [city, postcode] : [postcode, city])
      .filter(Boolean)
      .join(" ");
    const key = `${line}|${isStreet ? city : town}`.toLowerCase();
    if (found.has(key)) continue;
    found.set(key, {
      street: line,
      town,
      address: number ? `${line}, ${town}` : `${line} `,
      city: number ? null : city,
    });
    if (found.size === MOST) break;
  }
  return [...found.values()];
}
