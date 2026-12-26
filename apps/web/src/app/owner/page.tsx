import { getTranslations } from "next-intl/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { CSSProperties, ReactNode } from "react";
import { getOrganizations, serverGet, type Branch, type Organization } from "@/lib/server-api";
import { foodOf, type FoodKind } from "@ordorago/shared/foods";
import { draw, paletteStyle } from "@/owner/look";
import { ShopPage } from "@/owner/ShopPage";
import { AccountMenu } from "./AccountMenu";
import type { Billing } from "./plans/MyPlan";
import { ReviewStatus } from "./ReviewStatus";
import { laterFrom, putOffFrom } from "./put-off";
import { SetupGuide, type SetupState } from "./SetupGuide";
import { Today, type TodayState } from "./Today";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("owner") };
}

const TILE_ICONS = {
  qr: <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2M20 14v6h-6" />,
  screens: (
    <>
      <rect x="3" y="4" width="18" height="13" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </>
  ),
  team: (
    <>
      <circle cx="9" cy="8" r="4" />
      <path d="M2 21a7 7 0 0 1 14 0M16 4a4 4 0 0 1 0 8M19 15a7 7 0 0 1 3 6" />
    </>
  ),
  mine: <path d="M4 10v10h16V10M3 10l2-6h14l2 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0z" />,
} as const;

function Tile(props: {
  href: string;
  icon: keyof typeof TILE_ICONS;
  colours: CSSProperties;
  children: ReactNode;
}) {
  return (
    <li>
      <a href={props.href} className="shop-tile" style={props.colours}>
        {props.children}
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {TILE_ICONS[props.icon]}
        </svg>
      </a>
    </li>
  );
}

// Sends an owner to the first unfinished setup step, then the setup guide until the location
// is live, then their shop: live orders, today, and the way to everything else (decision 62)
export default async function OwnerHome({
  searchParams,
}: {
  searchParams: Promise<{ location?: string; later?: string }>;
}) {
  const orgs = await getOrganizations();
  if (orgs.length === 0) redirect("/owner/setup");
  if (orgs.some((o) => o.returning && o.role === "owner")) redirect("/owner/welcome");
  if (orgs.some((o) => o.role === "owner" && o.fix?.length)) redirect("/owner/fix");
  // Said once on each device, then the home opens as usual
  const ended = orgs.find((o) => o.role === "owner" && o.plan?.trialOver);
  if (ended && (await cookies()).get("free-told")?.value !== ended.id) redirect("/owner/over");
  const branches = (await serverGet<Branch[]>("/v1/branches")) ?? [];
  if (branches.length === 0) redirect("/owner/setup/location");

  const t = await getTranslations("owner");
  const ts = await getTranslations("shop");
  const tp = await getTranslations("plans");
  const managing = orgs.filter((o) => o.role !== "staff");

  // Decision 49: a restaurant ORDORAGO could not check has one way forward
  const rejected = managing.find((o) => o.reviewStatus === "rejected");
  if (rejected && !orgs.some((o) => o.reviewStatus === "approved")) {
    return <ReviewStatus look={draw(rejected.look)} name={rejected.name} />;
  }

  const lookLink = (org: Organization) =>
    org.role === "owner" ? (
      <a href={`/owner/look?restaurant=${org.id}`} className="shop-pill">
        {ts(org.look ? "changeLook" : "cook")}
      </a>
    ) : null;

  // Decision 83: every owner sees which plan they have, and the way to another one. First on the
  // page while there is something to decide or put right, last once a plan and a card are chosen
  const plansHref = (org: Organization) =>
    org.role === "owner" && org.plan ? `/owner/plans?restaurant=${org.id}` : null;
  const planLine = async (org: Organization) => {
    const href = plansHref(org);
    if (!href || !org.plan) return { first: null, last: null };
    const billing = await serverGet<Billing>(`/v1/organizations/${org.id}/billing`).catch(
      () => null,
    );
    const chosen = billing?.card && !billing.cancelled ? billing.chosen : null;
    const settled = chosen !== null && !billing?.paymentFailed;
    const now = billing?.paymentFailed
      ? tp("failed")
      : chosen
        ? tp(`names.${chosen.plan}`)
        : org.plan.daysLeft
          ? ts("freeDays", { count: org.plan.daysLeft })
          : ts(`plans.${org.plan.plan}`);
    const go = billing?.paying ? "changeCard" : chosen ? "change" : "see";
    const line = (
      <a
        href={href}
        className="shop-plan"
        data-first={!settled || undefined}
        data-failed={billing?.paymentFailed || undefined}
      >
        <span>
          {t("plan")}
          <small>{now}</small>
        </span>
        <span className="shop-plan-go">{tp(go)}</span>
      </a>
    );
    return settled ? { first: null, last: line } : { first: line, last: null };
  };

  // Decision 50: the setup guide, for the first location not live yet
  const starting = managing.find(
    (o) => o.reviewStatus !== "rejected" && branches.some((b) => b.orgId === o.id && !b.liveAt),
  );
  const next = starting ? branches.find((b) => b.orgId === starting.id && !b.liveAt) : undefined;
  const setup = next ? await serverGet<SetupState>(`/v1/branches/${next.id}/setup`) : null;
  if (starting && next && setup) {
    const kept = await cookies();
    const putOff = [
      ...putOffFrom(next.id, (name) => kept.get(name)?.value),
      ...laterFrom((await searchParams).later),
    ];
    const line = await planLine(starting);
    return (
      <ShopPage
        look={draw(starting.look)}
        name={starting.name}
        corner={<AccountMenu name={starting.name} planHref={plansHref(starting)} />}
        stage={
          <div className="shop-stage-bar">
            <span />
            {lookLink(starting)}
          </div>
        }
      >
        {starting.plan?.daysLeft ? line.first : null}
        <SetupGuide
          orgName={starting.name}
          branch={{ id: next.id, name: next.name }}
          initial={setup}
          putOff={putOff}
        />
        {starting.plan?.daysLeft ? line.last : (line.first ?? line.last)}
      </ShopPage>
    );
  }

  const { location } = await searchParams;
  const branch = branches.find((b) => b.id === location) ?? (branches[0] as Branch);
  const org = orgs.find((o) => o.id === branch.orgId) ?? (orgs[0] as Organization);
  const today = await serverGet<TodayState>(`/v1/branches/${branch.id}/today`).catch(() => null);
  const line = await planLine(org);
  const colours = (kind: FoodKind) => paletteStyle(foodOf(kind));
  const look = draw(org.look);
  const plan = org.role === "owner" ? org.plan?.plan : undefined;
  return (
    <ShopPage
      look={look}
      name={org.name}
      home
      corner={
        <AccountMenu
          name={org.name}
          planHref={plan && plan !== "pilot" ? `/owner/plan?location=${branch.id}` : plansHref(org)}
        />
      }
      {...(branch.liveAt
        ? {
            openWord: ts(org.paused ? "paused" : "open"),
            stage: (
              <div className="shop-stage-bar">
                <span className="shop-pill">{ts(org.paused ? "paused" : "open")}</span>
              </div>
            ),
          }
        : {})}
    >
      <h1 className="sr-only">{org.name}</h1>
      {line.first}
      {branches.length > 1 ? (
        <nav className="shop-places" aria-label={t("title")}>
          {branches.map((b) => (
            <a
              key={b.id}
              href={`/owner?location=${b.id}`}
              aria-current={b.id === branch.id ? "page" : undefined}
            >
              <span>{b.name}</span>
            </a>
          ))}
        </nav>
      ) : null}
      {today ? <Today key={branch.id} branchId={branch.id} initial={today} /> : null}
      <ul className="shop-tiles">
        <Tile href={`/owner/locations/${branch.id}/stand`} icon="qr" colours={colours("cafe")}>
          {ts("qr")}
        </Tile>
        <Tile
          href={`/owner/tablet?location=${branch.id}`}
          icon="screens"
          colours={colours("sushi")}
        >
          {ts("screens")}
        </Tile>
        <Tile href={`/owner/pins/${branch.id}`} icon="team" colours={colours("burger")}>
          {ts("team")}
        </Tile>
        <Tile href={`/owner/locations/${branch.id}`} icon="mine" colours={paletteStyle(look)}>
          {ts("mine")}
        </Tile>
      </ul>
      {line.last}
    </ShopPage>
  );
}
