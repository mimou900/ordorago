// Help: the contact address first (Apple checks that the support URL leads to "actual
// contact information"), then the questions customers and restaurants actually ask.
import { useTranslations } from "next-intl";
import { OPERATOR } from "./operator";
import { PageHeading, SiteFrame, linkClass } from "./SiteFrame";

const QUESTIONS = ["noApp", "noAlert", "stop", "data", "restaurant"] as const;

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
      <div className="flex flex-col gap-8">
        {QUESTIONS.map((q) => (
          <section key={q} aria-labelledby={`q-${q}`}>
            <h3 id={`q-${q}`} className="m-0 mb-2 font-display text-[20px] font-bold">
              {t(`faq.${q}.q`)}
            </h3>
            <p className="m-0 max-w-[64ch] text-[17px] leading-relaxed text-text-on-ink-card">
              {t(`faq.${q}.a`)}
            </p>
          </section>
        ))}
      </div>
    </SiteFrame>
  );
}
