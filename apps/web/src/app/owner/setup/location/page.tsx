import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { enabledLocales } from "@/i18n/locales";
import { defaultsFor } from "@/lib/setup";
import { serverGet, type Branch, type Organization } from "@/lib/server-api";
import { draw } from "@/owner/look";
import "../../owner.css";
import { CounterSetup } from "./CounterSetup";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("location") };
}

export default async function LocationStep() {
  const orgs = (await serverGet<Organization[]>("/v1/organizations")) ?? [];
  const org = orgs.find((o) => o.role === "owner");
  if (!org) redirect("/owner/setup");
  const branches = (await serverGet<Branch[]>("/v1/branches")) ?? [];
  if (branches.length > 0) redirect("/owner");

  const { languages, timezone } = defaultsFor(org.country, enabledLocales());
  // What customers read, in the language they read it in
  const t = await getTranslations({ locale: languages[0] ?? "en", namespace: "counterSetup" });
  return (
    <CounterSetup
      orgId={org.id}
      name={org.name}
      look={draw(org.look)}
      languages={languages}
      timezone={timezone}
      pickup={t("pickup")}
    />
  );
}
