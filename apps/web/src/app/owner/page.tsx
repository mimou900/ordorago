import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { Heading, Screen } from "@/components/ui";
import { Wordmark } from "@/components/Wordmark";
import { serverGet, type Branch, type Organization } from "@/lib/server-api";
import { ReviewStatus } from "./ReviewStatus";
import { SignOutButton } from "./SignOutButton";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("owner") };
}

// Sends an owner to the first unfinished setup step, else lists their locations
export default async function OwnerHome() {
  const orgs = (await serverGet<Organization[]>("/v1/organizations")) ?? [];
  if (orgs.length === 0) redirect("/owner/setup");
  const branches = (await serverGet<Branch[]>("/v1/branches")) ?? [];
  if (branches.length === 0) redirect("/owner/setup/location");

  const t = await getTranslations("owner");
  const tc = await getTranslations("common");
  // Decision 49: until ORDORAGO has approved the restaurant, the owner sees where the check
  // stands instead of the tablet set-up. Owners and managers of several restaurants see the
  // first one waiting.
  const waiting = orgs.find((o) => o.role !== "staff" && o.reviewStatus !== "approved");
  if (waiting && !orgs.some((o) => o.reviewStatus === "approved")) {
    return (
      <ReviewStatus
        status={waiting.reviewStatus === "rejected" ? "rejected" : "pending"}
        locations={branches
          .filter((b) => b.orgId === waiting.id)
          .map((b) => ({ id: b.id, name: b.name }))}
        signOut={<SignOutButton label={t("signOut")} />}
      />
    );
  }
  return (
    <Screen top={<Wordmark label={tc("logo")} />} foot={<SignOutButton label={t("signOut")} />}>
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
