import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { LOCALE_COOKIE, enabledLocales, pickLocale } from "./locales";

export default getRequestConfig(async ({ locale: asked }) => {
  const live = enabledLocales();
  // A page asking for a language itself (the counter screen speaks the location's
  // languages, whoever set it up) gets it, if it is live; otherwise the visitor's choice
  const locale =
    asked && (live as readonly string[]).includes(asked)
      ? (asked as (typeof live)[number])
      : pickLocale(
          (await cookies()).get(LOCALE_COOKIE)?.value,
          (await headers()).get("accept-language"),
          live,
        );
  return { locale, messages: (await import(`../../messages/${locale}.json`)).default };
});
