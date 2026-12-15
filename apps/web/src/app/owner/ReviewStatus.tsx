// Decision 49: where the restaurant's check stands, frames 2 and 7 of
// docs/design/owner-setup-guide.html. Amber clock while we check: waiting on ORDORAGO, not an
// error. No spinner and no countdown (rule 10): we give the usual delay, not a made-up time.
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Heading, Screen } from "@/components/ui";
import { Wordmark } from "@/components/Wordmark";

const SUPPORT_EMAIL = "support@ordorago.com";

export function ReviewStatus({
  status,
  locations,
  signOut,
}: {
  status: "pending" | "rejected";
  locations: { id: string; name: string }[];
  signOut: ReactNode;
}) {
  const t = useTranslations("review");
  const to = useTranslations("owner");
  const tc = useTranslations("common");

  if (status === "rejected") {
    return (
      <Screen
        top={<Wordmark label={tc("logo")} />}
        foot={
          <>
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="flex min-h-[58px] w-full items-center justify-center rounded-pill bg-pearl px-5 text-center text-lg font-semibold text-ink no-underline"
            >
              {t("write", { email: SUPPORT_EMAIL })}
            </a>
            {signOut}
          </>
        }
      >
        <Heading title={t("rejectedTitle")} lede={t("rejectedLede")} />
      </Screen>
    );
  }

  return (
    <Screen top={<Wordmark label={tc("logo")} />} foot={signOut}>
      <div
        aria-hidden="true"
        className="flex size-16 items-center justify-center rounded-full bg-amber/15 text-amber"
      >
        <svg
          width="34"
          height="34"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      </div>
      <Heading title={t("pendingTitle")} lede={t("pendingLede")} />
      <ol className="m-0 flex list-none flex-col gap-3 p-0">
        {(["stepLook", "stepCall", "stepThen"] as const).map((key, i) => (
          <li key={key} className="flex items-start gap-3 text-[16px] text-text-secondary">
            <span
              aria-hidden="true"
              className="flex size-7 shrink-0 items-center justify-center rounded-full border border-solid border-control-border font-display text-sm font-bold text-pearl"
            >
              {i + 1}
            </span>
            <span className="pt-0.5">{t(key)}</span>
          </li>
        ))}
      </ol>
      {locations.length > 0 ? (
        <div className="flex flex-col gap-2">
          <p className="m-0 text-[15px] text-text-tertiary">{t("meanwhile")}</p>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {locations.map((b) => (
              <li key={b.id}>
                <a
                  href={`/owner/locations/${b.id}`}
                  aria-label={to("settingsFor", { name: b.name })}
                  className="inline-flex min-h-11 items-center text-[16px] font-semibold text-pearl underline underline-offset-4"
                >
                  {b.name}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Screen>
  );
}
