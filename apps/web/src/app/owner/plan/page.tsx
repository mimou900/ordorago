import type { Plan } from "@ordorago/shared/plan";
import { getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { getOpenOrganizations, serverGet, type Branch, type PlanLimit } from "@/lib/server-api";
import { draw } from "@/owner/look";
import { BackButton } from "@/owner/BackButton";
import { ShopPage } from "@/owner/ShopPage";
import { CountRing } from "./CountRing";
import "./plan.css";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("plan") };
}

interface Count {
  orders: number;
  plan: Plan;
  limit: PlanLimit | null;
}

// How many orders count for the plan (decision 64, docs/design/counter-and-team.html)
export default async function PlanPage({
  searchParams,
}: {
  searchParams: Promise<{ location?: string }>;
}) {
  const orgs = await getOpenOrganizations();
  const branches = (await serverGet<Branch[]>("/v1/branches")) ?? [];
  const { location } = await searchParams;
  const branch = branches.find((b) => b.id === location) ?? branches[0];
  if (!branch) redirect("/owner");
  const org = orgs.find((o) => o.id === branch.orgId);
  // Closed until we have checked the restaurant (decision 88); /owner says so
  if (!org) redirect("/owner");
  // An API from before the plans has no count to show
  if (!org.plan || org.role !== "owner") notFound();
  const count = await serverGet<Count>(`/v1/branches/${branch.id}/count`);
  if (!count) notFound();

  const t = await getTranslations("plan");
  const { orders, limit } = count;
  return (
    <ShopPage
      look={draw(org.look)}
      name={org.name}
      back={<BackButton href={`/owner?location=${branch.id}`} label={t("back")} />}
    >
      <h1>{t("count")}</h1>
      <CountRing
        orders={orders}
        limit={limit?.orders ?? null}
        label={
          limit
            ? t(limit.per === "day" ? "ofToday" : "ofMonth", { count: orders, limit: limit.orders })
            : t("today")
        }
      />
      <p className="m-0 font-semibold">{t("rule")}</p>
      <p className="m-0 text-text-secondary">{t("busy")}</p>
      <div className="shop-end">
        <a href={`/owner/plans?restaurant=${org.id}`} className="shop-go">
          {(await getTranslations("plans"))("see")}
        </a>
      </div>
    </ShopPage>
  );
}
