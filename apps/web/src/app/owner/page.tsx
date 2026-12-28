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
import { FirstSteps } from "./FirstSteps";
import { isDone, type SetupState } from "./first-steps";
import { ReviewStatus } from "./ReviewStatus";
import { Today, type TodayState } from "./Today";
import { Waiting } from "./Waiting";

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

// An owner's home. Until ORDORAGO has checked the restaurant it is closed: the owner waits, or puts
// right what we asked for (decisions 49, 65 and 88). Then it is their shop: what is left before the
// first customer, then live orders and today, and the way to everything else (decision 62)
export default async function OwnerHome({
  searchParams,
}: {
  searchParams: Promise<{ location?: string }>;
}) {
  const orgs = await getOrganizations();
  if (orgs.length === 0) redirect("/owner/setup");
  if (orgs.some((o) => o.returning && o.role === "owner")) redirect("/owner/welcome");
  if (orgs.some((o) => o.role === "owner" && o.details && o.fix?.length)) redirect("/owner/fix");
  const open = orgs.filter((o) => o.reviewStatus === "approved");
  if (open.length === 0) {
    const waiting = orgs.find((o) => o.reviewStatus === "pending");
    if (waiting) return <Waiting org={waiting} />;
    // Decision 49: a restaurant ORDORAGO could not check has one way forward
    const refused = orgs[0] as Organization;
    return <ReviewStatus look={draw(refused.look)} name={refused.name} />;
  }
  // Said once on each device, then the home opens as usual
  const ended = open.find((o) => o.role === "owner" && o.plan?.trialOver);
  if (ended && (await cookies()).get("free-told")?.value !== ended.id) redirect("/owner/over");
  const branches = ((await serverGet<Branch[]>("/v1/branches")) ?? []).filter((b) =>
    open.some((o) => o.id === b.orgId),
  );
  if (branches.length === 0) redirect("/owner/setup/location");

  const t = await getTranslations("owner");
  const ts = await getTranslations("shop");
  const tp = await getTranslations("plans");
  const tf = await getTranslations("first");
  const { location } = await searchParams;
  const branch = branches.find((b) => b.id === location) ?? (branches[0] as Branch);
  const org = open.find((o) => o.id === branch.orgId) as Organization;

  // Decision 83: every owner sees which plan they have, and the way to another one. First on the
  // page while there is something to decide or put right, last once a plan and a card are chosen
  const plansHref = org.role === "owner" && org.plan ? `/owner/plans?restaurant=${org.id}` : null;
  const planLine = async () => {
    if (!plansHref || !org.plan) return { settled: true, line: () => null };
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
    const line = (first: boolean) => (
      <a
        href={plansHref}
        className="shop-plan"
        data-first={first || undefined}
        data-failed={billing?.paymentFailed || undefined}
      >
        <span>
          {t("plan")}
          <small>{now}</small>
        </span>
        <span className="shop-plan-go">{tp(go)}</span>
      </a>
    );
    return { settled, line };
  };

  const [plan, today, setup] = await Promise.all([
    planLine(),
    serverGet<TodayState>(`/v1/branches/${branch.id}/today`).catch(() => null),
    // The three things to do before the first customer; the server closes the list by itself
    branch.liveAt
      ? null
      : serverGet<SetupState>(`/v1/branches/${branch.id}/setup`).catch(() => null),
  ]);
  const left = setup && !setup.liveAt ? setup : null;
  // The plan waits under the list: first what brings the first customer
  const planFirst = !plan.settled && !left;
  const colours = (kind: FoodKind) => paletteStyle(foodOf(kind));
  const look = draw(org.look);
  const running = org.role === "owner" ? org.plan?.plan : undefined;
  return (
    <ShopPage
      look={look}
      name={org.name}
      home
      corner={
        <AccountMenu
          name={org.name}
          planHref={
            running && running !== "pilot" ? `/owner/plan?location=${branch.id}` : plansHref
          }
        />
      }
      {...(left ? {} : { openWord: ts(org.paused ? "paused" : "open") })}
      stage={
        <div className="shop-stage-bar">
          {left ? null : <span className="shop-pill">{ts(org.paused ? "paused" : "open")}</span>}
          {org.role === "owner" && (left || !org.look) ? (
            <a href={`/owner/look?restaurant=${org.id}`} className="shop-pill">
              {ts(org.look ? "changeLook" : "chooseLook")}
            </a>
          ) : null}
        </div>
      }
    >
      {left && !Object.values(isDone(left)).some(Boolean) ? (
        <h1>{tf("welcome", { name: org.name })}</h1>
      ) : (
        <h1 className={left ? undefined : "sr-only"}>{org.name}</h1>
      )}
      {planFirst ? plan.line(true) : null}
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
      {left ? <FirstSteps key={`first-${branch.id}`} branchId={branch.id} initial={left} /> : null}
      {today && (!left || today.orders > 0) ? (
        <Today key={branch.id} branchId={branch.id} initial={today} />
      ) : null}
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
      {planFirst ? null : plan.line(false)}
    </ShopPage>
  );
}
