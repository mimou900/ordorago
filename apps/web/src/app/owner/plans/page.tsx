import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { getOrganizations, serverGet, type Branch, type OwnLogo } from "@/lib/server-api";
import { draw } from "@/owner/look";
import { MyPlan, type Billing } from "./MyPlan";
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
export default async function PlansPage({
  searchParams,
}: {
  searchParams: Promise<{ restaurant?: string; setup?: string; card?: string; change?: string }>;
}) {
  const orgs = await getOrganizations();
  // An API from before the plans has none to choose
  const theirs = orgs.filter((o) => o.role === "owner" && o.plan);
  const { restaurant, setup, card, change } = await searchParams;
  const org = restaurant ? theirs.find((o) => o.id === restaurant) : theirs[0];
  if (!org) notFound();
  const locale = await getLocale();
  const days = org.plan?.daysLeft;
  const [billing, branches, logo] = await Promise.all([
    serverGet<Billing>(`/v1/organizations/${org.id}/billing`),
    serverGet<Branch[]>("/v1/branches"),
    serverGet<OwnLogo>(`/v1/organizations/${org.id}/logo`),
  ]);
  const next = branches?.length ? "/owner" : "/owner/setup/location";
  const added = card === "added";
  if (billing?.chosen && !change && (added || billing.card || billing.chosen.plan === "multi")) {
    const { cancelled, periodEndsAt } = billing;
    // Cancelled before anything was paid: they can choose again
    if (!cancelled || periodEndsAt) {
      return (
        <MyPlan
          orgId={org.id}
          name={org.name}
          look={draw(org.look)}
          billing={billing}
          date={periodEndsAt ? day(new Date(periodEndsAt), locale) : null}
          added={added}
          next={next}
          logo={logo?.allowed ? (logo.url ? "change" : "add") : null}
        />
      );
    }
  }
  return (
    <Plans
      name={org.name}
      several={theirs.length > 1}
      orgId={org.id}
      billing={billing}
      next={setup ? next : null}
      look={draw(org.look)}
      starts={days ? day(new Date(Date.now() + days * 24 * 60 * 60 * 1000), locale) : null}
    />
  );
}
