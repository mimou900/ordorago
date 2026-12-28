// ordorago.com/sitemap.xml: every page of the public website, countries and cities included, in every live language, each
// entry naming its translations.
import type { MetadataRoute } from "next";
import { enabledLocales } from "@/i18n/locales";
import { originsFrom } from "@/lib/origins";
import { languageAddresses, siteOrigin } from "@/site/metadata";
import { placePath, placesOf } from "@/site/markets";
import { localePath, SITE_PAGES } from "@/site/paths";

export default function sitemap(): MetadataRoute.Sitemap {
  // Staging must not be indexed, and has no public address to name
  if (!originsFrom(process.env)) return [];
  return [...Object.values(SITE_PAGES), ...placesOf().map(placePath)].flatMap((path) =>
    enabledLocales().map((locale) => ({
      url: `${siteOrigin()}${localePath(locale, path)}`,
      alternates: { languages: languageAddresses(path) },
    })),
  );
}
