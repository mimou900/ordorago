import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { getOrganizations, serverGet, type Branch } from "@/lib/server-api";
import { draw } from "@/owner/look";
import { pickupTexts } from "@/owner/pickups";
import { FirstCounter } from "./FirstCounter";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("location") };
}

export default async function LocationStep() {
  const org = (await getOrganizations()).find(
    (o) => o.role === "owner" && o.reviewStatus === "approved",
  );
  const branches = (await serverGet<Branch[]>("/v1/branches")) ?? [];
  if (!org || branches.some((b) => b.orgId === org.id)) redirect("/owner");
  return (
    <FirstCounter
      orgId={org.id}
      country={org.country}
      name={org.name}
      look={draw(org.look)}
      pickups={await pickupTexts()}
    />
  );
}
