"use client";

// The offers: Starter (free), Pro and Multi-site, monthly or yearly, with the founding offer
// (30 days of Pro free, no card) on top. Every "Start" button leads to the account sign-up.
// Three clear colours (decision 54): Starter white, Pro lime, Multi-site Ink.
// Features not built yet carry a "Soon" tag: nothing is promised that the product can't do.
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useSiteLinks } from "../links";
import { PRO_FROM } from "../prices";

const CARD: Record<Plan, string> = {
  starter: "site-white shadow-[0_30px_60px_-40px_rgb(20_22_31/0.35)]",
  pro: "site-offer-card shadow-[0_40px_70px_-40px_rgb(20_22_31/0.55)] lg:-my-5 lg:py-14",
  multi: "site-invert bg-ink text-pearl",
};

type Plan = "starter" | "pro" | "multi";
const PLANS: { id: Plan; month: number; year: number; features: string[]; soon: string[] }[] = [
  { id: "starter", month: 0, year: 0, features: ["orders", "stand", "tablet", "brand"], soon: [] },
  {
    id: "pro",
    month: PRO_FROM,
    year: 190,
    features: ["everything", "unlimited", "reports"],
    soon: ["reports"],
  },
  {
    id: "multi",
    month: 39,
    year: 390,
    features: ["everything", "sites", "account", "logo", "support"],
    soon: ["logo"],
  },
];

export function Pricing() {
  const t = useTranslations("site.home.pricing");
  const links = useSiteLinks();
  const [yearly, setYearly] = useState(false);

  return (
    <div className="mt-6">
      <p className="site-invert site-offer-text m-0 inline-block bg-ink rounded-pill px-5 py-3 font-display text-[16px] font-bold sm:text-[20px]">
        {t("offer")}
      </p>

      <div
        role="group"
        aria-label={t("billingLabel")}
        className="mx-auto mt-6 flex w-fit max-w-full gap-1 rounded-pill bg-surface p-1.5"
      >
        {[false, true].map((y) => (
          <button
            key={String(y)}
            type="button"
            aria-pressed={yearly === y}
            onClick={() => setYearly(y)}
            className={`flex min-h-11 items-center justify-center gap-1.5 rounded-pill px-3 text-[14px] whitespace-nowrap sm:gap-2 sm:px-5 sm:text-[15px] font-semibold ${yearly === y ? "bg-pearl text-ink" : "text-text-secondary hover:text-pearl"}`}
          >
            {y ? t("yearly") : t("monthly")}
            {y ? (
              <span className="site-offer-fill rounded-pill px-1.5 py-1 text-[11px] leading-tight sm:px-2.5 sm:text-[13px] font-semibold">
                {t("yearlySave")}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      <ul className="m-0 mt-8 grid list-none items-stretch gap-5 p-0 text-start lg:grid-cols-3">
        {PLANS.map((plan) => {
          const pro = plan.id === "pro";
          const price = yearly ? plan.year : plan.month;
          return (
            <li
              key={plan.id}
              aria-labelledby={`plan-${plan.id}`}
              className={`relative flex flex-col rounded-[32px] p-7 sm:p-8 ${CARD[plan.id]}`}
            >
              <div className="flex items-center justify-between gap-3">
                <h3 id={`plan-${plan.id}`} className="m-0 font-display text-[26px] font-bold">
                  {t(`${plan.id}.name`)}
                </h3>
                {pro ? (
                  <span className="rounded-pill bg-pearl px-3 py-1 text-ink text-[13px] font-semibold">
                    {t("recommended")}
                  </span>
                ) : null}
              </div>
              <p className="mt-1 mb-0 text-[15px] text-text-secondary">{t(`${plan.id}.for`)}</p>
              <p className="mt-6 mb-0 font-display text-[52px] leading-none font-bold tracking-[-0.035em]">
                {price === 0 ? t("free") : t(yearly ? "perYear" : "perMonth", { price })}
              </p>
              <ul className="mt-7 mb-8 flex list-none flex-col gap-3 p-0 text-[16px]">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5">
                    <Check />
                    <span>
                      {t(`${plan.id}.${f}`)}
                      {plan.soon.includes(f) ? (
                        <span className="ms-2 rounded-pill border border-control-border px-2 py-0.5 align-middle text-[12px] font-semibold text-text-secondary">
                          {t("soon")}
                        </span>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
              <a
                href={links.start}
                className="mt-auto inline-flex min-h-[54px] items-center justify-center rounded-pill px-4 text-center text-[16px] font-semibold transition-transform duration-150 ease-out active:scale-[0.97] bg-pearl text-ink"
              >
                {t(`${plan.id}.cta`)}
              </a>
            </li>
          );
        })}
      </ul>

      <p className="mx-auto mt-10 mb-0 max-w-[36em] text-[17px] text-text-secondary">{t("sub")}</p>
      <p className="mt-2 mb-0 text-sm text-text-tertiary">
        {t("fine")} {t("offerFine")}
      </p>
    </div>
  );
}

function Check() {
  return (
    <span
      aria-hidden="true"
      className="mt-[1px] grid size-[22px] flex-none place-items-center rounded-full bg-pearl text-ink"
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
    </span>
  );
}
