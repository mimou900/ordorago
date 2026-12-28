// What we tell machines about the page, as schema.org data: search engines use it to know who we
// are, and AI assistants to answer with facts (decision 89). Only what the page itself says, and
// nothing we don't have: no ratings, no reviews, no customer numbers (CLAUDE.md rule 10).
import type { Locale } from "@ordorago/shared/locales";
import { FREE_PER_MONTH, PRICES } from "@ordorago/shared/plan";
import { enabledLocales } from "@/i18n/locales";
import { MARKETS } from "./markets";
import { shareImage, siteOrigin } from "./metadata";
import { OPERATOR } from "./operator";
import { localePath, SITE_PAGES } from "./paths";
import type { Question } from "./Questions";

type Thing = Record<string, unknown>;

/** `<` is escaped, so no text can close the script. */
export function Structured({ things }: { things: readonly Thing[] }) {
  const json = JSON.stringify({ "@context": "https://schema.org", "@graph": things });
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: json.replaceAll("<", "\\u003c") }}
    />
  );
}

const id = (what: string) => `${siteOrigin()}/#${what}`;

const organization = (): Thing => ({
  "@type": "Organization",
  "@id": id("organization"),
  name: "ORDORAGO",
  url: siteOrigin(),
  logo: `${siteOrigin()}/icon.png`,
  email: OPERATOR.email,
  areaServed: MARKETS.map(({ code }) => ({ "@type": "Country", identifier: code })),
});

const euros = (price: number, name: string, more: Thing = {}): Thing => ({
  "@type": "Offer",
  name,
  price,
  priceCurrency: "EUR",
  ...more,
});

export function homeThings(locale: Locale, description: string, questions: Question[]): Thing[] {
  const url = `${siteOrigin()}${localePath(locale, SITE_PAGES.home)}`;
  return [
    organization(),
    {
      "@type": "WebSite",
      "@id": id("website"),
      name: "ORDORAGO",
      url: siteOrigin(),
      inLanguage: enabledLocales(),
      publisher: { "@id": id("organization") },
    },
    {
      "@type": "SoftwareApplication",
      "@id": id("app"),
      name: "ORDORAGO",
      url,
      description,
      image: shareImage(locale),
      applicationCategory: "BusinessApplication",
      operatingSystem: "Any, in a web browser",
      inLanguage: enabledLocales(),
      publisher: { "@id": id("organization") },
      offers: [
        euros(0, "Free", {
          eligibleQuantity: {
            "@type": "QuantitativeValue",
            maxValue: FREE_PER_MONTH,
            unitText: "orders per month",
          },
        }),
        euros(PRICES.pro.month, "Pro", {
          priceSpecification: {
            "@type": "UnitPriceSpecification",
            price: PRICES.pro.month,
            priceCurrency: "EUR",
            unitCode: "MON",
            valueAddedTaxIncluded: false,
          },
        }),
      ],
    },
    faqThing(questions),
  ];
}

export const faqThing = (questions: readonly Question[]): Thing => ({
  "@type": "FAQPage",
  mainEntity: questions.map(({ q, a }) => ({
    "@type": "Question",
    name: q,
    acceptedAnswer: { "@type": "Answer", text: a },
  })),
});

/** Where the page sits: ORDORAGO > Where we work > Lithuania. Paths have no language. */
export const trailThing = (
  locale: Locale,
  trail: readonly (readonly [name: string, path: string])[],
): Thing => ({
  "@type": "BreadcrumbList",
  itemListElement: trail.map(([name, path], i) => ({
    "@type": "ListItem",
    position: i + 1,
    name,
    item: `${siteOrigin()}${localePath(locale, path)}`,
  })),
});
