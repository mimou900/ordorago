import type { Locale } from "@ordorago/shared/locales";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { enabledLocales } from "@/i18n/locales";
import { originsFrom } from "@/lib/origins";
import { localePath, SITE_PAGES, type SitePage } from "./paths";

/** Open Graph wants a country with the language. A language missing here is left out. */
const OG_LOCALES: Partial<Record<Locale, string>> = { lt: "lt_LT", fr: "fr_FR", en: "en_GB" };

/** The website's address, for the absolute links search engines need. */
export const siteOrigin = () =>
  originsFrom(process.env)?.site ?? process.env.WEB_URL ?? "http://localhost:3000";

/** One page's address in every live language; "x-default" picks by the visitor. */
export function languageAddresses(page: SitePage, origin = siteOrigin()) {
  const path = SITE_PAGES[page];
  return {
    ...Object.fromEntries(enabledLocales().map((l) => [l, `${origin}${localePath(l, path)}`])),
    "x-default": `${origin}${path}`,
  };
}

// The rest of the web app stays out of search engines (root layout); the public site is
// meant to be found, on the live address only: staging would compete with it
export async function siteMetadata(page: SitePage) {
  const t = await getTranslations(`site.${page}`);
  const locale = (await getLocale()) as Locale;
  const title = page === "home" ? t("metaTitle") : t("title");
  const description = page === "home" ? t("metaDescription") : t("lede");
  const canonical = `${siteOrigin()}${localePath(locale, SITE_PAGES[page])}`;
  return {
    title: page === "home" ? { absolute: title } : title,
    description,
    robots: { index: originsFrom(process.env) !== null, follow: true },
    alternates: { canonical, languages: languageAddresses(page) },
    openGraph: {
      type: "website",
      siteName: "ORDORAGO",
      title,
      description,
      url: canonical,
      locale: OG_LOCALES[locale],
      alternateLocale: enabledLocales()
        .filter((l) => l !== locale)
        .flatMap((l) => OG_LOCALES[l] ?? []),
    },
  } satisfies Metadata;
}
