import { getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { enabledLocales } from "@/i18n/locales";
import { getOpenOrganizations, serverGet, type Branch } from "@/lib/server-api";
import { draw } from "@/owner/look";
import { LocationSettings } from "./LocationSettings";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("locationSettings") };
}

// One location's settings, its tablets
// and screens, and the way to its staff PINs and QR stand. The owner layout requires a
// session; the API decides who may change what.
export default async function LocationSettingsPage({
  params,
}: {
  params: Promise<{ branchId: string }>;
}) {
  const { branchId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(branchId)) notFound();
  const branch = await serverGet<Branch & { timezone: string; counterCode: string | null }>(
    `/v1/branches/${branchId}`,
  );
  if (!branch) notFound();
  const org = (await getOpenOrganizations()).find((o) => o.id === branch.orgId);
  // Closed until we have checked the restaurant (decision 88); /owner says so
  if (!org) redirect("/owner");
  const { role } = org;
  return (
    <LocationSettings
      branch={branch}
      allowed={role === "owner" || role === "manager"}
      locales={enabledLocales()}
      lookOf={role === "owner" ? org.id : null}
      look={draw(org.look)}
    />
  );
}
