import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

// The rest of the web app stays out of search engines (root layout); the public site is
// meant to be found
export async function siteMetadata(page: "home" | "support" | "privacy" | "terms" | "legal") {
  const t = await getTranslations(`site.${page}`);
  return {
    ...(page === "home" ? { title: { absolute: t("metaTitle") } } : { title: t("title") }),
    description: page === "home" ? t("metaDescription") : t("lede"),
    robots: { index: true, follow: true },
  } satisfies Metadata;
}
