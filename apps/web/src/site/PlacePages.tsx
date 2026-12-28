// Where ORDORAGO works: the list of countries, then one page for each country and city
// (decision 89, docs/growth.md). Facts come from the product itself (prices, languages, free
// days); what is said about a place is written for that place alone.
import { FREE_PER_MONTH, PRICES, TRIAL_DAYS } from "@ordorago/shared/plan";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useEuros } from "./euros";
import { languageNames, useSiteLinks } from "./links";
import { MARKETS, placeKey, placePath, type Place } from "./markets";
import { OPERATOR } from "./operator";
import { partHeading, partText, StartButton } from "./parts";
import { localePath } from "./paths";
import { QuestionList, type Question } from "./Questions";
import { linkClass, PageHeading, SiteFrame } from "./SiteFrame";

type Texts = Record<string, unknown> & {
  title: string;
  lede: string;
  about: string;
  faq?: Record<string, { q: string; a: string }>;
};

export const countryName = (locale: string, code: string) =>
  new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;

/** A place's own words. `t` is for "site.restaurants". */
export function placeWords(
  t: ReturnType<typeof useTranslations<"site.restaurants">>,
  place: Place,
) {
  const key = placeKey(place);
  const say = (part: string) => t(`${key}.${part}` as "title", { email: OPERATOR.email } as never);
  const { faq = {} } = t.raw(key as never) as Texts;
  return {
    title: say("title"),
    lede: say("lede"),
    about: say("about"),
    questions: Object.keys(faq).map((id): Question => ({
      id,
      q: say(`faq.${id}.q`),
      a: say(`faq.${id}.a`),
    })),
  };
}

function PlaceLinks({ places }: { places: readonly Place[] }) {
  const t = useTranslations("site.restaurants");
  const locale = useLocale();
  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {places.map((place) => (
        <li key={placeKey(place)}>
          <Link
            href={localePath(locale as "en", placePath(place))}
            className="flex min-h-[64px] items-center justify-between gap-4 rounded-card bg-surface px-6 py-4 font-display text-[20px] font-bold hover:underline"
          >
            {place.city ? placeWords(t, place).title : countryName(locale, place.market.code)}
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="size-5 flex-none text-text-tertiary rtl:-scale-x-100"
            >
              <path d="M9 6l6 6-6 6" />
            </svg>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function PlacesPage() {
  const t = useTranslations("site.restaurants");
  return (
    <SiteFrame page="restaurants">
      <PageHeading title={t("title")} lede={t("lede")} />
      <h2 className={partHeading}>{t("listTitle")}</h2>
      <PlaceLinks places={MARKETS.map((market) => ({ market }))} />
      <h2 className={partHeading}>{t("elsewhereTitle")}</h2>
      <p className={`${partText} mb-7`}>{t("elsewhere", { languages: languageNames() })}</p>
      <StartButton>{t("start")}</StartButton>
    </SiteFrame>
  );
}

const FACTS = ["languages", "need", "price", "trial", "data"] as const;

export function PlacePage({ place }: { place: Place }) {
  const t = useTranslations("site.restaurants");
  const euros = useEuros();
  const links = useSiteLinks();
  const words = placeWords(t, place);
  const values = {
    languages: languageNames(),
    orders: FREE_PER_MONTH,
    price: euros(PRICES.pro["two-years"]),
    days: TRIAL_DAYS,
  };
  const { market, city } = place;
  const cities = city ? [] : market.cities.map((c) => ({ market, city: c }));
  return (
    <SiteFrame page="restaurants" path={placePath(place)}>
      <PageHeading title={words.title} lede={words.lede} />
      <StartButton>{t("start")}</StartButton>
      <p className={`${partText} mt-10`}>{words.about}</p>
      <h2 className={partHeading}>{t("factsTitle")}</h2>
      <dl className="m-0 rounded-card bg-surface px-6 py-2">
        {FACTS.map((fact) => (
          <div
            key={fact}
            className="grid gap-x-6 gap-y-1 border-b border-solid border-border py-4 last:border-b-0 sm:grid-cols-[12rem_1fr]"
          >
            <dt className="text-[15px] text-text-secondary">{t(`facts.${fact}.label`)}</dt>
            <dd className="m-0 text-[17px]">{t(`facts.${fact}.value`, values)}</dd>
          </div>
        ))}
      </dl>
      {cities.length > 0 ? (
        <>
          <h2 className={partHeading}>{t("citiesTitle")}</h2>
          <PlaceLinks places={cities} />
        </>
      ) : null}
      {words.questions.length > 0 ? (
        <>
          <h2 className={partHeading}>{t("faqTitle")}</h2>
          <QuestionList items={words.questions} />
        </>
      ) : null}
      <p className="mt-14 mb-0 text-[17px]">
        <Link
          href={links.page("pager")}
          className={`${linkClass} inline-flex min-h-11 items-center`}
        >
          {t("pagerLink")}
        </Link>
      </p>
    </SiteFrame>
  );
}
