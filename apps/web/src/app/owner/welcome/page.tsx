import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { serverGet, type Organization } from "@/lib/server-api";
import { draw } from "@/owner/look";
import { ShopPage } from "@/owner/ShopPage";
import { WelcomeBack } from "./WelcomeBack";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("welcome") };
}

// This restaurant had its free days already (decision 64, docs/design/counter-and-team.html)
export default async function WelcomePage() {
  const orgs = (await serverGet<Organization[]>("/v1/organizations")) ?? [];
  const org = orgs.find((o) => o.returning && o.role === "owner");
  if (!org) redirect("/owner");
  return (
    <ShopPage look={draw(org.look)} name={org.name}>
      <WelcomeBack orgId={org.id} />
    </ShopPage>
  );
}
