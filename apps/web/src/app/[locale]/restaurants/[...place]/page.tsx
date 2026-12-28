// A country (/lt/restaurants/lithuania) or a city in it. Which ones exist: src/site/markets.ts.
import type { Locale } from "@ordorago/shared/locales";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { findPlace, placePath } from "@/site/markets";
import { placeMetadata } from "@/site/metadata";
import { SITE_PAGES } from "@/site/paths";
import { countryName, PlacePage, placeWords } from "@/site/PlacePages";
import { faqThing, Structured, trailThing } from "@/site/structured";

type Props = { params: Promise<{ place: string[] }> };

const asked = async ({ params }: Props) => findPlace((await params).place) ?? notFound();

export const generateMetadata = async (props: Props) => placeMetadata(await asked(props));

export default async function PlaceRoute(props: Props) {
  const place = await asked(props);
  const t = await getTranslations("site.restaurants");
  const nav = await getTranslations("site.nav");
  const locale = (await getLocale()) as Locale;
  const { questions, title } = placeWords(t, place);
  const { market, city } = place;
  return (
    <>
      <Structured
        things={[
          trailThing(locale, [
            ["ORDORAGO", SITE_PAGES.home],
            [nav("restaurants"), SITE_PAGES.restaurants],
            [countryName(locale, market.code), placePath({ market })],
            ...(city ? [[title, placePath(place)] as const] : []),
          ]),
          ...(questions.length > 0 ? [faqThing(questions)] : []),
        ]}
      />
      <PlacePage place={place} />
    </>
  );
}
