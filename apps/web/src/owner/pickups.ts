import { getTranslations } from "next-intl/server";
import type { Locale } from "@ordorago/shared/locales";
import { enabledLocales } from "@/i18n/locales";

/** "Collect it at the counter" in every live language: customers read it in theirs. */
export async function pickupTexts(): Promise<Partial<Record<Locale, string>>> {
  const texts = await Promise.all(
    enabledLocales().map(async (locale) => [
      locale,
      (await getTranslations({ locale, namespace: "counterSetup" }))("pickup"),
    ]),
  );
  return Object.fromEntries(texts);
}
