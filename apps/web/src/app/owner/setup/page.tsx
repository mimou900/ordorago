import { getLocale, getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { addressHelp, connectionCountry } from "@/lib/address-help";
import { countryFor } from "@/lib/setup";
import { getOrganizations } from "@/lib/server-api";
import { BusinessSetup } from "./BusinessSetup";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("business") };
}

export default async function BusinessStep() {
  const orgs = await getOrganizations();
  if (orgs.length > 0) redirect("/owner/setup/location");
  return (
    <BusinessSetup
      defaultCountry={countryFor(await connectionCountry(), await getLocale())}
      addressSearch={await addressHelp()}
    />
  );
}
