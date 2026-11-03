import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { Heading, Screen } from "@/components/ui";
import { Wordmark } from "@/components/Wordmark";
import { serverGet, type Branch, type Organization } from "@/lib/server-api";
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
  return (
    <Screen top={<Wordmark label={tc("logo")} />} foot={<SignOutButton label={t("signOut")} />}>
      <Heading title={t("title")} lede={t("settingsSoon")} />
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {branches.map((b) => (
          <li key={b.id} className="rounded-card bg-surface px-5 py-4">
            <p className="m-0 font-display text-xl font-bold">{b.name}</p>
            <p className="m-0 text-sm text-text-tertiary">{b.pickupText}</p>
          </li>
        ))}
      </ul>
    </Screen>
  );
}
