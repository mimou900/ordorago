import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Heading, Screen } from "@/components/ui";
import { Wordmark } from "@/components/Wordmark";
import { previewNumber } from "@/lib/setup";
import { serverGet, type Branch } from "@/lib/server-api";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("ready") };
}

export default async function SetupDone({
  searchParams,
}: {
  searchParams: Promise<{ branch?: string }>;
}) {
  const { branch: id } = await searchParams;
  const branch = id && UUID.test(id) ? await serverGet<Branch>(`/v1/branches/${id}`) : null;
  if (!branch) redirect("/owner");

  const t = await getTranslations("ready");
  const tt = await getTranslations("tracker");
  return (
    <Screen
      foot={
        // "Print the QR stand" joins here in Phase 1, when QR stands exist
        <Link
          href="/owner"
          className="flex min-h-[58px] w-full items-center justify-center rounded-pill bg-pearl text-lg font-semibold text-ink no-underline"
        >
          {t("settings")}
        </Link>
      }
    >
      <Wordmark os={["done", "done", "ready"]} size="lg" label={tt("done")} />
      <Heading
        title={<span aria-live="polite">{t("title", { name: branch.name })}</span>}
        lede={t("lede")}
      />
      <div className="flex flex-col gap-1 rounded-card bg-surface px-5 py-[18px]">
        <small className="text-text-tertiary">{t("numbersLike")}</small>
        <b dir="ltr" className="font-display text-xl font-bold">
          {previewNumber(branch.settings.numberFormat)}
        </b>
      </div>
    </Screen>
  );
}
