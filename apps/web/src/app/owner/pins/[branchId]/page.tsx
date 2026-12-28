import { getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { getOpenOrganizations, serverGet, type Branch } from "@/lib/server-api";
import "../../owner.css";
import "./team.css";
import { StaffPins } from "./StaffPins";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("staffPins") };
}

// My team (docs/design/counter-and-team.html): who may cancel, for one location. The owner layout already requires a session; the
// API decides who may see and change PINs (owners, and the location's manager).
export default async function StaffPinsPage({ params }: { params: Promise<{ branchId: string }> }) {
  const { branchId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(branchId)) notFound();
  const branch = await serverGet<Branch>(`/v1/branches/${branchId}`);
  if (!branch) notFound();
  // Closed until we have checked the restaurant (decision 88); /owner says so
  if (!(await getOpenOrganizations()).some((o) => o.id === branch.orgId)) redirect("/owner");
  return <StaffPins branchId={branch.id} timeZone={branch.timezone} />;
}
