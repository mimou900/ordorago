import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { addressHelp } from "@/lib/address-help";
import { isCountry } from "@/lib/setup";
import { serverGet, type Organization } from "@/lib/server-api";
import { BackButton } from "@/owner/BackButton";
import { draw } from "@/owner/look";
import { ShopPage } from "@/owner/ShopPage";
import { FixForm } from "./FixForm";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("fix") };
}

// What we asked the owner to correct before we decide (decision 65), and nothing else. When we asked
// for nothing: all they sent us, for as long as they wait (decision 88)
export default async function FixPage() {
  const orgs = (await serverGet<Organization[]>("/v1/organizations")) ?? [];
  const theirs = orgs.filter((o) => o.role === "owner" && o.details);
  const org = theirs.find((o) => o.fix?.length) ?? theirs[0];
  if (!org?.details) redirect("/owner");
  const { address, websiteUrl, phone } = org.details;
  const asked = org.fix ?? [];
  return (
    <ShopPage
      look={draw(org.look)}
      name={org.name}
      back={
        asked.length > 0 ? undefined : (
          <BackButton href="/owner" label={(await getTranslations("waiting"))("title")} />
        )
      }
    >
      <FixForm
        orgId={org.id}
        fields={asked}
        sent={{
          name: org.name,
          address: address ?? "",
          websiteUrl: websiteUrl ?? "",
          phone: phone ?? "",
        }}
        country={isCountry(org.country) ? org.country : "LT"}
        addressSearch={await addressHelp()}
      />
    </ShopPage>
  );
}
