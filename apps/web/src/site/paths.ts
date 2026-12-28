// The public website's pages and their address in each language: ordorago.com/lt/support.
// Search engines need one address per language; the address without a language ("/support")
// sends each visitor to theirs (src/proxy.ts).
import type { Locale } from "@ordorago/shared/locales";

export const SITE_PAGES = {
  home: "/",
  pager: "/restaurant-pager",
  restaurants: "/restaurants",
  support: "/support",
  privacy: "/privacy",
  terms: "/terms",
  legal: "/legal",
} as const;
export type SitePage = keyof typeof SITE_PAGES;

/** "/support" in Lithuanian is "/lt/support"; the home page is "/lt". */
export const localePath = (locale: Locale, path: string) => `/${locale}${path === "/" ? "" : path}`;

/** Splits "/lt/support" into its language and page. Null when it starts with no live language. */
export function splitLocalePath(
  pathname: string,
  live: readonly Locale[],
): { locale: Locale; path: string } | null {
  const [, first = "", ...rest] = pathname.split("/");
  const locale = live.find((l) => l === first);
  return locale ? { locale, path: `/${rest.join("/")}` } : null;
}

export const isSitePath = (path: string) =>
  (Object.values(SITE_PAGES) as string[]).includes(path) || path.startsWith("/restaurants/");
