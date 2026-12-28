// Where ORDORAGO is open for restaurants, for the website: one page per country, and one per city
// inside it (decision 89, docs/growth.md). Everywhere else in Europe can still sign up.
//
// A page is only for a place where we have something true and different to say: its words are in
// messages, site.restaurants.countries.<code>, in every live language (test/guards.test.ts). Pages
// that only swap the name of a city are what Google calls doorway pages, and it removes them.

export interface Market {
  /** ISO country code; its name comes from the visitor's browser language (Intl.DisplayNames). */
  code: string;
  /** In the address, the same in every language: /lt/restaurants/lithuania. */
  slug: string;
  /** Cities with a page of their own; words in site.restaurants.countries.<code>.cities.<slug>. */
  cities: readonly string[];
}

export const MARKETS: readonly Market[] = [
  { code: "LT", slug: "lithuania", cities: [] },
  { code: "FR", slug: "france", cities: [] },
];

export interface Place {
  market: Market;
  city?: string;
}

const pathOf = ({ market, city }: Place) => `/restaurants/${market.slug}${city ? `/${city}` : ""}`;
export { pathOf as placePath };

/** Every country and city page there is. */
export const placesOf = (markets: readonly Market[] = MARKETS): Place[] =>
  markets.flatMap((market) => [{ market }, ...market.cities.map((city) => ({ market, city }))]);

/** ["lithuania", "vilnius"] from the address, or null when there is no such page. */
export const findPlace = (
  slugs: readonly string[],
  markets: readonly Market[] = MARKETS,
): Place | null =>
  placesOf(markets).find((p) => placeSlugs(p).join("/") === slugs.join("/")) ?? null;

const placeSlugs = ({ market, city }: Place) => [market.slug, ...(city ? [city] : [])];

/** Where a place's words are, under site.restaurants. */
export const placeKey = ({ market, city }: Place) =>
  `countries.${market.code}${city ? `.cities.${city}` : ""}`;
