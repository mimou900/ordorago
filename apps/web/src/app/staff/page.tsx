import { getTranslations } from "next-intl/server";
import { enabledLocales } from "@/i18n/locales";
import { StaffQueue } from "./StaffQueue";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("staff") };
}

// The shared tablet's queue. Who the tablet is lives in its own storage (a device key), so
// the page renders in the browser; no session or cookie is involved.
export default function StaffPage() {
  return <StaffQueue locales={enabledLocales()} />;
}
