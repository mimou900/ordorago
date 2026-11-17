import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { enabledLocales } from "@/i18n/locales";
import { serverGet, type Branch, type Organization } from "@/lib/server-api";
import { SetupForm } from "./SetupForm";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("staffSetup") };
}

// Frame S5: the owner or a manager, signed in on the tablet itself, picks the location and
// names the tablet. The API decides who may; this page only offers what they may choose.
export default async function StaffSetupPage() {
  const session = await serverGet<{ user: { id: string; email: string } }>("/v1/auth/get-session");
  if (!session) redirect("/sign-in");
  const orgs = (await serverGet<Organization[]>("/v1/organizations")) ?? [];
  const managed = new Set(orgs.filter((o) => o.role !== "staff").map((o) => o.id));
  const branches = ((await serverGet<Branch[]>("/v1/branches")) ?? []).filter((b) =>
    managed.has(b.orgId),
  );
  return (
    <SetupForm
      email={session.user.email}
      allowed={managed.size > 0}
      locations={branches.map((b) => ({ id: b.id, name: b.name }))}
      locales={enabledLocales()}
    />
  );
}
