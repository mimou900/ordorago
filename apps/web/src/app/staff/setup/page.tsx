import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { enabledLocales } from "@/i18n/locales";
import { getOrganizations, serverGet, type Branch } from "@/lib/server-api";
import { SetupForm } from "./SetupForm";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("staffSetup") };
}

// Frame S5: the owner or a manager, signed in on the tablet itself, picks the location and
// names the tablet. The API decides who may; this page only offers what they may choose.
export default async function StaffSetupPage({
  searchParams,
}: {
  searchParams: Promise<{ stay?: string }>;
}) {
  const session = await serverGet<{ user: { id: string; email: string } }>("/v1/auth/get-session");
  if (!session) redirect("/sign-in");
  const orgs = await getOrganizations();
  const managing = orgs.filter((o) => o.role !== "staff");
  // Decision 49: no tablets before ORDORAGO has approved the restaurant; /owner says why
  if (managing.length > 0 && managing.every((o) => o.reviewStatus !== "approved")) {
    redirect("/owner");
  }
  const managed = new Set(managing.filter((o) => o.reviewStatus === "approved").map((o) => o.id));
  const branches = ((await serverGet<Branch[]>("/v1/branches")) ?? []).filter((b) =>
    managed.has(b.orgId),
  );
  return (
    <SetupForm
      email={session.user.email}
      allowed={managed.size > 0}
      locations={branches.map((b) => ({ id: b.id, name: b.name }))}
      locales={enabledLocales()}
      orderQr={branches.some((b) => b.settings.orderQr !== undefined)}
      stay={(await searchParams).stay !== undefined}
    />
  );
}
