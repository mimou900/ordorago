import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import {
  COUNTRY_HEADER,
  LOCALE_COOKIE,
  LOCALE_HEADER,
  enabledLocales,
  localeForCountry,
  pickLocale,
} from "./locales";
import { loadMessages } from "./messages";

export default getRequestConfig(async ({ locale: asked }) => {
  const live = enabledLocales();
  const sent = await headers();
  // A page asking for a language itself (the counter screen speaks the location's
  // languages, whoever set it up) gets it, if it is live; then the language in the website's
  // address; otherwise the visitor's choice, their phone's language or their country's
  const fixed = live.find((l) => l === asked) ?? live.find((l) => l === sent.get(LOCALE_HEADER));
  const locale =
    fixed ??
    pickLocale(
      (await cookies()).get(LOCALE_COOKIE)?.value,
      sent.get("accept-language"),
      live,
      localeForCountry(sent.get(COUNTRY_HEADER), live),
    );
  return { locale, messages: await loadMessages(locale) };
});
