import { getTranslations } from "next-intl/server";
import { enabledLocales } from "@/i18n/locales";
import { CounterScreen, type CounterTexts } from "./CounterScreen";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("counter") };
}

// The counter screen (docs/design/counter-and-team.html). It speaks to customers, so its title is in the
// location's languages, not the person who set it up: the texts of every live language
// come along, and the screen picks the location's main and second language.
export default async function CounterPage() {
  const texts: Record<string, CounterTexts> = {};
  for (const locale of enabledLocales()) {
    const t = await getTranslations({ locale, namespace: "counter" });
    texts[locale] = {
      title: t("title"),
      preparing: t("preparing"),
      empty: t("empty"),
      emptyLede: t("emptyLede"),
      scan: t("scan"),
      first: t("first"),
      noApp: t("noApp"),
    };
  }
  return <CounterScreen texts={texts} />;
}
