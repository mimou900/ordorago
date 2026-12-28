import { getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { getOpenOrganizations, serverGet, type OwnLogo } from "@/lib/server-api";
import { draw } from "@/owner/look";
import { LogoEditor } from "./LogoEditor";
import "./logo.css";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("logo") };
}

// The restaurant's own logo (decision 73), part of Personalised
export default async function LogoPage({
  searchParams,
}: {
  searchParams: Promise<{ restaurant?: string }>;
}) {
  const { restaurant } = await searchParams;
  // Several restaurants: the one they came from, or the one the plans page shows
  const org = (await getOpenOrganizations()).find(
    (o) => o.role === "owner" && (restaurant ? o.id === restaurant : o.plan),
  );
  const logo = org && (await serverGet<OwnLogo>(`/v1/organizations/${org.id}/logo`));
  if (!org) redirect("/owner");
  // An API from before the logos
  if (!logo) notFound();
  if (!logo.allowed) redirect(`/owner/plans?restaurant=${org.id}`);
  return <LogoEditor orgId={org.id} name={org.name} look={draw(org.look)} url={logo.url} />;
}
