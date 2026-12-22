import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { Heading, Screen } from "@/components/ui";
import { Wordmark } from "@/components/Wordmark";
import { serverGet, type Branch, type Organization } from "@/lib/server-api";
import { previewNumber } from "@/lib/setup";
import { ReviewStatus } from "./ReviewStatus";
import { SetupGuide, type SetupState } from "./SetupGuide";
import { SignOutButton } from "./SignOutButton";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("owner") };
}

// Sends an owner to the first unfinished setup step, then the setup guide until the location
// is live, then lists their locations
export default async function OwnerHome() {
  const orgs = (await serverGet<Organization[]>("/v1/organizations")) ?? [];
  if (orgs.length === 0) redirect("/owner/setup");
  const branches = (await serverGet<Branch[]>("/v1/branches")) ?? [];
  if (branches.length === 0) redirect("/owner/setup/location");

  const t = await getTranslations("owner");
  const tc = await getTranslations("common");
  const signOut = <SignOutButton label={t("signOut")} />;
  const managing = orgs.filter((o) => o.role !== "staff");

  // Decision 49: a restaurant ORDORAGO could not check has one way forward
  const rejected = managing.find((o) => o.reviewStatus === "rejected");
  if (rejected && !orgs.some((o) => o.reviewStatus === "approved")) {
    return <ReviewStatus signOut={signOut} />;
  }

  // Decision 50: the setup guide, for the first location not live yet
  const org = managing.find(
    (o) => o.reviewStatus !== "rejected" && branches.some((b) => b.orgId === o.id && !b.liveAt),
  );
  const branch = org ? branches.find((b) => b.orgId === org.id && !b.liveAt) : undefined;
  const setup = branch ? await serverGet<SetupState>(`/v1/branches/${branch.id}/setup`) : null;
  if (org && branch && setup) {
    return (
      <Screen top={<Wordmark label={tc("logo")} />} foot={signOut} align="start">
        <SetupGuide
          orgName={org.name}
          branch={{ id: branch.id, name: branch.name }}
          testNumber={previewNumber(branch.settings.numberFormat) ?? "1"}
          initial={setup}
        />
      </Screen>
    );
  }

  return (
    <Screen top={<Wordmark label={tc("logo")} />} foot={signOut}>
      <Heading title={t("title")} lede={t("lede")} />
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {branches.map((b) => (
          <li key={b.id} className="rounded-card bg-surface px-5 py-4">
            <p className="m-0 font-display text-xl font-bold">{b.name}</p>
            <p className="m-0 text-sm text-text-tertiary">{b.pickupText}</p>
            <a
              href={`/owner/locations/${b.id}`}
              aria-label={t("settingsFor", { name: b.name })}
              className="mt-2 inline-flex min-h-11 items-center text-[15px] font-semibold text-pearl underline underline-offset-4"
            >
              {t("settings")}
            </a>
          </li>
        ))}
      </ul>
      <a
        href="/staff/setup"
        className="inline-flex min-h-[52px] items-center justify-center rounded-pill border-[1.5px] border-solid border-control-border px-5 text-base font-semibold text-pearl no-underline"
      >
        {t("setUpTablet")}
      </a>
    </Screen>
  );
}
