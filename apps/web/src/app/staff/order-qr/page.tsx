import { getTranslations } from "next-intl/server";
import { enabledLocales } from "@/i18n/locales";
import { linkOrigin } from "@/lib/origins";
import { OrderQrScreen, type OrderQrTexts } from "./OrderQrScreen";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("orderQr") };
}

// The order QR screen (docs/design/order-qr-screen.html, Q1 to Q5). Like the counter screen
// it speaks to customers: the texts of every live language come along, and the screen picks
// the location's main and second language.
export default async function OrderQrPage() {
  const texts: Record<string, OrderQrTexts> = {};
  for (const locale of enabledLocales()) {
    const t = await getTranslations({ locale, namespace: "orderQr" });
    texts[locale] = {
      yourOrder: t("yourOrder"),
      scan: t("scan"),
      noApp: t("noApp"),
      // The number is only known in the browser: it takes the place of {number} there
      scanned: t("scanned", { number: "{number}" }),
      scannedNext: t("scannedNext"),
      idle: t("idle"),
      idleNext: t("idleNext"),
      offline: t("offline"),
      offlineWhy: t("offlineWhy"),
    };
  }
  // The website's address when there is one, else the address this page was opened on
  return <OrderQrScreen texts={texts} linkOrigin={linkOrigin("")} />;
}
