import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { serverGet, type Organization } from "@/lib/server-api";
import { draw } from "@/owner/look";
import { ShopPage } from "@/owner/ShopPage";
import { NowFree } from "./NowFree";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("over") };
}

// The free days are over and nothing stopped (docs/design/restaurant-area.html): said once
export default async function OverPage() {
  const orgs = (await serverGet<Organization[]>("/v1/organizations")) ?? [];
  const org = orgs.find((o) => o.role === "owner" && o.plan?.trialOver);
  if (!org) redirect("/owner");
  return (
    <ShopPage look={draw(org.look)} name={org.name}>
      <NowFree orgId={org.id} />
    </ShopPage>
  );
}
