// Help: the contact address first (Apple checks that the support URL leads to "actual
// contact information"), then the questions customers and restaurants actually ask.
import { FREE_PER_MONTH } from "@ordorago/shared/plan";
import { useTranslations } from "next-intl";
import { OPERATOR } from "./operator";
import { QuestionList } from "./Questions";
import { PageHeading, SiteFrame, linkClass } from "./SiteFrame";

export const SUPPORT_FAQ = [
  "noApp",
  "noAlert",
  "stop",
  "data",
  "restaurant",
  "price",
  "cancel",
] as const;

export function SupportPage() {
  const t = useTranslations("site.support");
  return (
    <SiteFrame page="support">
      <PageHeading title={t("title")} lede={t("lede")} />
      <div className="rounded-card bg-surface px-6 py-6">
        <p className="m-0 text-[15px] text-text-secondary">{t("emailLabel")}</p>
        <p className="mt-1 mb-0 font-display text-[24px] font-bold [overflow-wrap:anywhere]">
          <a href={`mailto:${OPERATOR.email}`} className={linkClass}>
            {OPERATOR.email}
          </a>
        </p>
        <p className="mt-3 mb-0 text-[15.5px] text-text-on-ink-card">{t("answerTime")}</p>
      </div>
      <h2 className="mt-14 mb-6 font-display text-[28px] leading-tight font-bold">
        {t("faqTitle")}
      </h2>
      <QuestionList
        items={SUPPORT_FAQ.map((id) => ({
          id,
          q: t(`faq.${id}.q`),
          a: t(`faq.${id}.a`, { orders: FREE_PER_MONTH }),
        }))}
      />
    </SiteFrame>
  );
}
