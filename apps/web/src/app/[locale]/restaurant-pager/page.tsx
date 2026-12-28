import type { Locale } from "@ordorago/shared/locales";
import { getLocale, getTranslations } from "next-intl/server";
import { siteMetadata } from "@/site/metadata";
import { PAGER_FAQ, PagerPage } from "@/site/PagerPage";
import { SITE_PAGES } from "@/site/paths";
import { faqThing, Structured, trailThing } from "@/site/structured";

export const generateMetadata = () => siteMetadata("pager");

export default async function Pager() {
  const t = await getTranslations("site");
  const locale = (await getLocale()) as Locale;
  return (
    <>
      <Structured
        things={[
          trailThing(locale, [
            ["ORDORAGO", SITE_PAGES.home],
            [t("nav.pager"), SITE_PAGES.pager],
          ]),
          faqThing(
            PAGER_FAQ.map((id) => ({ id, q: t(`home.faq.${id}.q`), a: t(`home.faq.${id}.a`) })),
          ),
        ]}
      />
      <PagerPage />
    </>
  );
}
