import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { enabledLocales } from "@/i18n/locales";
import { serverGet, type Branch, type Organization } from "@/lib/server-api";
import { LocationSettings } from "./LocationSettings";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("locationSettings") };
}

// Frames O1 and O2 (docs/design/owner-settings.html): one location's settings, its tablets
// and screens, and the way to its staff PINs and QR stand. The owner layout requires a
// session; the API decides who may change what.
export default async function LocationSettingsPage({
  params,
}: {
  params: Promise<{ branchId: string }>;
}) {
  const { branchId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(branchId)) notFound();
  const branch = await serverGet<Branch & { timezone: string }>(`/v1/branches/${branchId}`);
  if (!branch) notFound();
  const orgs = (await serverGet<Organization[]>("/v1/organizations")) ?? [];
  const org = orgs.find((o) => o.id === branch.orgId);
  const role = org?.role;
  return (
    <LocationSettings
      branch={branch}
      allowed={role === "owner" || role === "manager"}
      locales={enabledLocales()}
      // An API from before the looks (decision 62) sends none, and can't save one either
      lookOf={role === "owner" && org?.look !== undefined ? org.id : null}
    />
  );
}
