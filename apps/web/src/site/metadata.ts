import { LANGUAGES, type Locale } from "@ordorago/shared/locales";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { enabledLocales } from "@/i18n/locales";
import { originsFrom } from "@/lib/origins";
import { shotLocale } from "./home/screens";
import { placeKey, placePath, type Place } from "./markets";
import { localePath, SITE_PAGES, type SitePage } from "./paths";

/** The website's address, for the absolute links search engines need. */
export const siteOrigin = () =>
  originsFrom(process.env)?.site ?? process.env.WEB_URL ?? "http://localhost:3000";

/** The picture shown with a link to us, made by scripts/capture-share-images.mjs. */
export const shareImage = (locale: string) =>
  `${siteOrigin()}/site/share/${shotLocale(locale)}.jpg`;

/** One page's address in every live language; "x-default" picks by the visitor. */
export function languageAddresses(path: string, origin = siteOrigin()) {
  return {
    ...Object.fromEntries(enabledLocales().map((l) => [l, `${origin}${localePath(l, path)}`])),
    "x-default": `${origin}${path}`,
  };
}

// The rest of the web app stays out of search engines (root layout); the public site is
// meant to be found, on the live address only: staging would compete with it
async function pageMetadata(path: string, title: string, description: string, whole = false) {
  const locale = (await getLocale()) as Locale;
  const canonical = `${siteOrigin()}${localePath(locale, path)}`;
  const images = [{ url: shareImage(locale), width: 1200, height: 630 }];
  return {
    title: whole ? { absolute: title } : title,
    description,
    robots: { index: originsFrom(process.env) !== null, follow: true },
    alternates: { canonical, languages: languageAddresses(path) },
    openGraph: {
      type: "website",
      siteName: "ORDORAGO",
      title,
      description,
      url: canonical,
      images,
      locale: LANGUAGES[locale].region,
      alternateLocale: enabledLocales()
        .filter((l) => l !== locale)
        .map((l) => LANGUAGES[l].region),
    },
    twitter: { card: "summary_large_image", title, description, images },
  } satisfies Metadata;
}

export async function siteMetadata(page: SitePage) {
  const t = await getTranslations(`site.${page}`);
  return page === "home"
    ? pageMetadata(SITE_PAGES.home, t("metaTitle"), t("metaDescription"), true)
    : pageMetadata(SITE_PAGES[page], t("title"), t("lede"));
}

export async function placeMetadata(place: Place) {
  const t = await getTranslations("site.restaurants");
  const text = (key: "metaTitle" | "lede") => t(`${placeKey(place)}.${key}` as "title");
  return pageMetadata(placePath(place), text("metaTitle"), text("lede"));
}
