// The website's links, in the visitor's language. `lang` goes along to the app: on the live
// site it has another address (app.ordorago.com), which cannot read the website's cookie.
import type { Locale } from "@ordorago/shared/locales";
import { useLocale } from "next-intl";
import { enabledLocales, NATIVE_NAMES } from "@/i18n/locales";
import { localePath, SITE_PAGES, type SitePage } from "./paths";

export function useSiteLinks() {
  const locale = useLocale() as Locale;
  return {
    page: (page: SitePage) => localePath(locale, SITE_PAGES[page]),
    /** A part of the home page, from any page. */
    section: (id: string) => `${localePath(locale, "/")}#${id}`,
    /** "Start free": the email-code sign-in, told as creating an account. */
    start: `/sign-in?start&lang=${locale}`,
    owner: `/owner?lang=${locale}`,
  };
}

/** The languages customers can read today, each in its own name. */
export const languageNames = () =>
  enabledLocales()
    .map((l) => NATIVE_NAMES[l])
    .join(", ");
