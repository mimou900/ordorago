import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { serverGet, type Organization } from "@/lib/server-api";
import { draw } from "@/owner/look";
import { Plans } from "./Plans";
import "./plans.css";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("plans") };
}

/** Written here, so the phone's own time zone can't make it another day. */
const day = (date: Date, locale: string) =>
  new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale, {
    day: "numeric",
    month: "long",
    timeZone: "Europe/Vilnius",
  }).format(date);

// The plans (decision 61, docs/design/restaurant-area.html), in the restaurant's own colours
export default async function PlansPage() {
  const orgs = (await serverGet<Organization[]>("/v1/organizations")) ?? [];
  // An API from before the plans has none to choose
  const org = orgs.find((o) => o.role === "owner" && o.plan);
  if (!org) notFound();
  const locale = await getLocale();
  const days = org.plan?.daysLeft;
  return (
    <Plans
      name={org.name}
      look={draw(org.look)}
      starts={days ? day(new Date(Date.now() + days * 24 * 60 * 60 * 1000), locale) : null}
    />
  );
}
