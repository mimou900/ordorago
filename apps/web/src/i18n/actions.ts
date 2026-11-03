"use server";

import { cookies } from "next/headers";
import { LOCALE_COOKIE, enabledLocales } from "./locales";

/** Saves the visitor's language. Ignores anything that is not a live language. */
export async function setLocale(locale: string) {
  if (!(enabledLocales() as string[]).includes(locale)) return;
  (await cookies()).set(LOCALE_COOKIE, locale, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    httpOnly: true,
  });
}
