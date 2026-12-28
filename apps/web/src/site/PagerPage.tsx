// "Restaurant pagers: buzzers or the customer's phone?": the page for an owner who looks for a
// pager and does not know us yet (decision 89). It answers the question first and is fair to
// buzzers: that is what people, search engines and AI assistants quote. Prices are the real ones.
import { FREE_PER_MONTH, PRICES, TRIAL_DAYS } from "@ordorago/shared/plan";
import { useTranslations } from "next-intl";
import { useEuros } from "./euros";
import { partHeading, partText, StartButton } from "./parts";
import { QuestionList } from "./Questions";
import { PageHeading, SiteFrame } from "./SiteFrame";

/** Asked on the home page too: the same answers. */
export const PAGER_FAQ = ["app", "locked", "noPhone", "pos"] as const;
const ROWS = ["buy", "range", "lost", "coming"] as const;

export function PagerPage() {
  const t = useTranslations("site.pager");
  const th = useTranslations("site.home");
  const euros = useEuros();
  const cell = "border-b border-solid border-border py-3 pe-4 text-start align-top";
  return (
    <SiteFrame page="pager">
      <PageHeading title={t("title")} lede={t("lede")} />
      <StartButton>{t("start")}</StartButton>

      {(["buzzer", "phone"] as const).map((kind) => (
        <section key={kind} aria-labelledby={kind}>
          <h2 id={kind} className={partHeading}>
            {t(`${kind}.title`)}
          </h2>
          <p className={partText}>{t(`${kind}.body`)}</p>
        </section>
      ))}

      <h2 id="compare" className={partHeading}>
        {t("compareTitle")}
      </h2>
      <table aria-labelledby="compare" className="w-full border-collapse text-[16px]">
        <thead>
          <tr className="text-text-secondary">
            <th scope="col" className={`${cell} font-semibold`}>
              <span className="sr-only">{t("compareTopic")}</span>
            </th>
            <th scope="col" className={`${cell} font-semibold`}>
              {th("compare.colPagers")}
            </th>
            <th scope="col" className={`${cell} font-semibold text-pearl`}>
              {th("compare.colUs")}
            </th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map((row) => (
            <tr key={row}>
              <th scope="row" className={`${cell} font-normal text-text-secondary`}>
                {th(`compare.rows.${row}.label`)}
              </th>
              <td className={cell}>{th(`compare.rows.${row}.pagers`)}</td>
              <td className={`${cell} font-semibold`}>{th(`compare.rows.${row}.us`)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2 className={partHeading}>{t("when.title")}</h2>
      <div className="grid gap-8 sm:grid-cols-2">
        {(
          [
            ["buzzerTitle", ["buzzer1", "buzzer2"]],
            ["phoneTitle", ["phone1", "phone2", "phone3"]],
          ] as const
        ).map(([title, points]) => (
          <section key={title} aria-labelledby={title}>
            <h3 id={title} className="m-0 mb-2 font-display text-[20px] font-bold">
              {t(`when.${title}`)}
            </h3>
            <ul className="m-0 flex list-disc flex-col gap-2 ps-5 text-[17px] text-text-on-ink-card">
              {points.map((p) => (
                <li key={p}>{t(`when.${p}`)}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <h2 className={partHeading}>{t("cost.title")}</h2>
      <p className={partText}>
        {t("cost.body", {
          orders: FREE_PER_MONTH,
          month: euros(PRICES.pro.month),
          price: euros(PRICES.pro["two-years"]),
          days: TRIAL_DAYS,
        })}
      </p>

      <h2 className={partHeading}>{t("faqTitle")}</h2>
      <QuestionList
        items={PAGER_FAQ.map((id) => ({ id, q: th(`faq.${id}.q`), a: th(`faq.${id}.a`) }))}
      />
    </SiteFrame>
  );
}
