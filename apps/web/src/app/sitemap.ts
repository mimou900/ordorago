// ordorago.com/sitemap.xml: every page of the public website in every live language, each
// entry naming its translations.
import type { MetadataRoute } from "next";
import { enabledLocales } from "@/i18n/locales";
import { languageAddresses, siteOrigin } from "@/site/metadata";
import { localePath, SITE_PAGES, type SitePage } from "@/site/paths";

export default function sitemap(): MetadataRoute.Sitemap {
  return (Object.keys(SITE_PAGES) as SitePage[]).flatMap((page) =>
    enabledLocales().map((locale) => ({
      url: `${siteOrigin()}${localePath(locale, SITE_PAGES[page])}`,
      alternates: { languages: languageAddresses(page) },
    })),
  );
}
