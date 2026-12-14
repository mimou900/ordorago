// ordorago.com: what the product does, in the customer's three steps, then one line for
// restaurants. No prices and no sign-up: the pilot starts with an email.
import { useTranslations } from "next-intl";
import { OPERATOR } from "./operator";
import { SiteFrame } from "./SiteFrame";

// The step markers repeat the wordmark's three O's: waiting, done, ready
const STEPS = [
  { key: "scan", marker: "border-pearl" },
  { key: "number", marker: "border-pearl bg-pearl" },
  { key: "ring", marker: "site-ready-step" },
] as const;

export function HomePage() {
  const t = useTranslations("site.home");
  return (
    <SiteFrame wide>
      <div className="grid items-center gap-14 md:grid-cols-[1.15fr_0.85fr]">
        <div>
          <h1 className="m-0 font-display text-[44px] leading-[1.02] font-bold tracking-[-0.02em] [overflow-wrap:anywhere] sm:text-[64px]">
            {t("title")}
          </h1>
          <p className="mt-5 mb-0 max-w-[34em] text-[19px] leading-relaxed text-text-secondary">
            {t("lede")}
          </p>
          <ol className="m-0 mt-10 flex list-none flex-col gap-5 p-0" aria-label={t("stepsLabel")}>
            {STEPS.map(({ key, marker }) => (
              <li key={key} className="flex items-start gap-4">
                <span
                  aria-hidden="true"
                  className={`mt-1 inline-block size-5 flex-none rounded-full border-[3px] ${marker}`}
                />
                <span className="text-[18px] leading-snug">
                  <b className="block font-display text-[20px] font-bold">
                    {t(`steps.${key}.title`)}
                  </b>
                  <span className="text-text-secondary">{t(`steps.${key}.body`)}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
        <ReadyPhone />
      </div>

      <ul className="m-0 mt-20 grid list-none gap-4 p-0 sm:grid-cols-3">
        {(["noApp", "noAccount", "deleted"] as const).map((fact) => (
          <li key={fact} className="rounded-card bg-surface px-6 py-5">
            <b className="block font-display text-[19px] font-bold">{t(`facts.${fact}.title`)}</b>
            <span className="mt-1 block text-[15.5px] text-text-on-ink-card">
              {t(`facts.${fact}.body`)}
            </span>
          </li>
        ))}
      </ul>

      <section
        aria-labelledby="restaurants"
        className="mt-20 flex flex-col gap-6 border-t border-divider pt-12 md:flex-row md:items-end md:justify-between"
      >
        <div className="max-w-[36em]">
          <h2 id="restaurants" className="m-0 font-display text-[30px] leading-tight font-bold">
            {t("restaurants.title")}
          </h2>
          <p className="mt-3 mb-0 text-[17px] leading-relaxed text-text-on-ink-card">
            {t("restaurants.body")}
          </p>
        </div>
        <div className="flex flex-none flex-col items-start gap-2 md:items-end">
          <a
            href={`mailto:${OPERATOR.email}`}
            className="inline-flex min-h-[58px] items-center justify-center rounded-pill bg-pearl px-7 text-lg font-semibold text-ink"
          >
            {t("restaurants.cta")}
          </a>
          <span className="text-[15px] text-text-secondary">{OPERATOR.email}</span>
        </div>
      </section>
    </SiteFrame>
  );
}

/** The customer's phone at the moment the kitchen presses READY (an illustration). */
function ReadyPhone() {
  const t = useTranslations("site.home.example");
  return (
    <figure className="m-0 flex justify-center">
      <div
        role="img"
        aria-label={t("label")}
        className="w-[260px] rounded-[44px] border-[10px] border-surface bg-surface shadow-[0_30px_80px_rgb(0_0_0/0.45)]"
      >
        <div
          aria-hidden="true"
          className="site-ready-screen flex min-h-[460px] flex-col items-center justify-between rounded-[34px] px-6 pt-10 pb-7 text-center"
        >
          <span className="grid size-[76px] place-items-center rounded-full bg-ink">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" className="text-pearl">
              <path
                d="M5 12.5l4.5 4.5L19 7.5"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="font-display text-[26px] leading-tight font-bold">{t("title")}</span>
          <span className="font-display text-[84px] leading-none font-bold tracking-[0.01em]">
            034
          </span>
          <span className="text-[15px] font-semibold">{t("where")}</span>
          <span className="site-ready-button flex min-h-14 w-full items-center justify-center rounded-pill font-display text-[19px] font-bold">
            {t("coming")}
          </span>
        </div>
      </div>
    </figure>
  );
}
