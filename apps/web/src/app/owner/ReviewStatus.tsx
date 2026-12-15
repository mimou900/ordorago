// Decision 49: a restaurant ORDORAGO could not check, frame 7 of
// docs/design/owner-setup-guide.html. No blame and one way forward; the reason is in our
// email, written by a person. While the check is pending, the setup guide shows it instead.
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Heading, Screen } from "@/components/ui";
import { Wordmark } from "@/components/Wordmark";

const SUPPORT_EMAIL = "support@ordorago.com";

export function ReviewStatus({ signOut }: { signOut: ReactNode }) {
  const t = useTranslations("review");
  const tc = useTranslations("common");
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
