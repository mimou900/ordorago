import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { addressHelp } from "@/lib/address-help";
import { isCountry } from "@/lib/setup";
import { serverGet, type Organization } from "@/lib/server-api";
import { draw } from "@/owner/look";
import { ShopPage } from "@/owner/ShopPage";
import { FixForm } from "./FixForm";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("fix") };
}

// What we asked the owner to correct before we decide (decision 65), and nothing else
export default async function FixPage() {
  const orgs = (await serverGet<Organization[]>("/v1/organizations")) ?? [];
  const org = orgs.find((o) => o.role === "owner" && o.fix?.length);
  if (!org?.fix) redirect("/owner");
  return (
    <ShopPage look={draw(org.look)} name={org.name}>
      <FixForm
        orgId={org.id}
        fields={org.fix}
        country={isCountry(org.country) ? org.country : "LT"}
        addressSearch={await addressHelp()}
      />
    </ShopPage>
  );
}
