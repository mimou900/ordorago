import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { draw } from "@/owner/look";
import { getOrganizations, serverGet, type Branch } from "@/lib/server-api";
import { previewNumber } from "@/lib/setup";
import "../owner.css";
import { TestOrder } from "./TestOrder";
import { laterFrom, laterIn } from "../put-off";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("testOrder") };
}

// "The test order" in docs/design/restaurant-area.html, for one location of an approved
// restaurant (decision 49); /owner says why if it is not.
export default async function TestOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ location?: string; later?: string }>;
}) {
  const { location, later } = await searchParams;
  const known = ((await serverGet<Branch[]>("/v1/branches")) ?? []).find((b) => b.id === location);
  const org = (await getOrganizations()).find((o) => o.id === known?.orgId);
  if (!known || !org || org.role === "staff" || org.reviewStatus !== "approved") redirect("/owner");
  const branch = await serverGet<Branch & { counterCode: string | null }>(
    `/v1/branches/${known.id}`,
  );
  if (!branch?.counterCode) redirect("/owner");
  return (
    <TestOrder
      branchId={branch.id}
      counterCode={branch.counterCode}
      number={previewNumber(branch.settings.numberFormat) ?? "1"}
      afterLater={`/owner?${laterIn([...laterFrom(later), "test"])}`}
      settingUp={branch.liveAt === null}
      look={draw(org.look)}
      name={org.name}
    />
  );
}
