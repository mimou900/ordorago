import { getTranslations } from "next-intl/server";
import { enabledLocales } from "@/i18n/locales";
import { TabletCode } from "./TabletCode";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("staffSetup") };
}

// "On the tablet" in docs/design/restaurant-area.html. No session: the code says which restaurant.
export default function TabletPage() {
  return <TabletCode locales={enabledLocales()} />;
}
