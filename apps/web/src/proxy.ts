// Languages in the public website's addresses, before the page is drawn:
//   /lt/support    the help page in Lithuanian, whoever opens it (what search engines index)
//   /support       sends the visitor on to it in their own language
//   /sign-in?lang= keeps the language chosen on the website when it hands over to the app
// The customer page, staff and owner screens have no language in their address.
import { NextResponse, type NextRequest } from "next/server";
import {
  COUNTRY_HEADER,
  LOCALE_COOKIE,
  LOCALE_COOKIE_OPTIONS,
  LOCALE_HEADER,
  enabledLocales,
  localeForCountry,
  pickLocale,
} from "./i18n/locales";
import { isSitePath, localePath, splitLocalePath } from "./site/paths";

export function proxy(request: NextRequest) {
  const live = enabledLocales();
  const url = request.nextUrl.clone();
  const { pathname } = url;

  const inLanguage = splitLocalePath(pathname, live);
  if (inLanguage && isSitePath(inLanguage.path)) {
    // The page itself is src/app/[locale]; this only names its language to the root layout
    const headers = new Headers(request.headers);
    headers.set(LOCALE_HEADER, inLanguage.locale);
    return NextResponse.next({ request: { headers } });
  }

  if (isSitePath(pathname)) {
    const locale = pickLocale(
      request.cookies.get(LOCALE_COOKIE)?.value,
      request.headers.get("accept-language"),
      live,
      localeForCountry(request.headers.get(COUNTRY_HEADER), live),
    );
    url.pathname = localePath(locale, pathname);
    // Temporary, and never stored: the next visitor may speak another language
    const response = NextResponse.redirect(url, 307);
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Accept-Language, Cookie");
    return response;
  }

  const lang = url.searchParams.get("lang");
  if (lang !== null) {
    url.searchParams.delete("lang");
    const response = NextResponse.redirect(url, 307);
    const chosen = live.find((l) => l === lang);
    if (chosen) response.cookies.set(LOCALE_COOKIE, chosen, LOCALE_COOKIE_OPTIONS);
    return response;
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/",
    "/(restaurant-pager|support|privacy|terms|legal)",
    "/restaurants/:path*",
    "/:locale([a-z]{2})",
    "/:locale([a-z]{2})/(restaurant-pager|support|privacy|terms|legal)",
    "/:locale([a-z]{2})/restaurants/:path*",
    "/sign-in",
    "/owner",
  ],
};
