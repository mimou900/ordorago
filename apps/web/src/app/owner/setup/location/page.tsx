import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { enabledLocales } from "@/i18n/locales";
import { defaultsFor } from "@/lib/setup";
import { serverGet, type Branch, type Organization } from "@/lib/server-api";
import { LocationForm } from "./LocationForm";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("location") };
}

export default async function LocationStep() {
  const orgs = (await serverGet<Organization[]>("/v1/organizations")) ?? [];
  const org = orgs.find((o) => o.role === "owner");
  if (!org) redirect("/owner/setup");
  const branches = (await serverGet<Branch[]>("/v1/branches")) ?? [];
  if (branches.length > 0) redirect("/owner");

  const live = enabledLocales();
  const defaults = defaultsFor(org.country, live);
  const t = await getTranslations("location");
  return (
    <LocationForm
      orgId={org.id}
      liveLocales={live}
      defaultLanguages={defaults.languages}
      defaultTimezone={defaults.timezone}
      defaultPickup={t("pickupDefault")}
    />
  );
}
