import { getLocale, getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { countryForLocale } from "@/lib/setup";
import { serverGet, type Organization } from "@/lib/server-api";
import { BusinessForm } from "./BusinessForm";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("business") };
}

export default async function BusinessStep() {
  const orgs = (await serverGet<Organization[]>("/v1/organizations")) ?? [];
  if (orgs.length > 0) redirect("/owner/setup/location");
  return <BusinessForm defaultCountry={countryForLocale(await getLocale())} />;
}
