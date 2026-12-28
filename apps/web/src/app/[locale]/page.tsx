import type { Locale } from "@ordorago/shared/locales";
import { getLocale, getTranslations } from "next-intl/server";
import { HOME_FAQ, HomePage } from "@/site/HomePage";
import { languageNames } from "@/site/links";
import { siteMetadata } from "@/site/metadata";
import { homeThings, Structured } from "@/site/structured";

export const generateMetadata = () => siteMetadata("home");

export default async function Home() {
  const t = await getTranslations("site.home");
  const locale = (await getLocale()) as Locale;
  const questions = HOME_FAQ.map((id) => ({
    id,
    q: t(`faq.${id}.q`),
    a: t(`faq.${id}.a`, { languages: languageNames() }),
  }));
  return (
    <>
      <Structured things={homeThings(locale, t("metaDescription"), questions)} />
      <HomePage />
    </>
  );
}
