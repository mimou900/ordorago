"use client";

// The offers: Starter (free), Pro and Multi-site, monthly or yearly, with the founding offer
// (30 days of Pro free, no card) on top. Every "Start" button leads to the account sign-up.
// Lime is the accent here (decision 52): the offer, the yearly saving, the ticks and Pro.
// Features not built yet carry a "Soon" tag: nothing is promised that the product can't do.
import { useTranslations } from "next-intl";
import { useState } from "react";
import { START_HREF } from "../links";

type Plan = "starter" | "pro" | "multi";
const PLANS: { id: Plan; month: number; year: number; features: string[]; soon: string[] }[] = [
  { id: "starter", month: 0, year: 0, features: ["orders", "stand", "tablet", "brand"], soon: [] },
  {
    id: "pro",
    month: 19,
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
  const [yearly, setYearly] = useState(false);

  return (
    <div className="mt-8">
      {/* What pagers cost, before our price (the reference the owner already knows) */}
      <p className="mx-auto mt-0 mb-8 max-w-[34em] text-[18px] leading-relaxed text-text-secondary sm:text-[20px]">
        {t("anchor")}
      </p>
      {/* The founding offer */}
      <p className="m-0 inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-[28px] site-offer-fill px-6 py-3 text-[16px] sm:text-[18px]">
        <b className="font-display">{t("offerTag")}</b>
        <span>{t("offer")}</span>
      </p>
      <p className="mt-3 mb-0 text-sm text-text-tertiary">{t("offerFine")}</p>

      <div
        role="group"
        aria-label={t("billingLabel")}
        className="mx-auto mt-10 inline-grid grid-cols-2 gap-1 rounded-pill bg-surface p-1.5"
      >
        {[false, true].map((y) => (
          <button
            key={String(y)}
            type="button"
            aria-pressed={yearly === y}
            onClick={() => setYearly(y)}
            className={`flex min-h-11 items-center justify-center gap-2 rounded-pill px-5 text-[15px] font-semibold ${yearly === y ? "bg-pearl text-ink" : "text-text-secondary hover:text-pearl"}`}
          >
            {y ? t("yearly") : t("monthly")}
            {y ? (
              <span className="site-offer-fill rounded-pill px-2.5 py-1 text-[13px] leading-tight font-semibold">
                {t("yearlySave")}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      <ul className="m-0 mt-10 grid list-none items-stretch gap-5 p-0 text-start lg:grid-cols-3">
        {PLANS.map((plan) => {
          const pro = plan.id === "pro";
          const price = yearly ? plan.year : plan.month;
          return (
            <li
              key={plan.id}
              aria-labelledby={`plan-${plan.id}`}
              className={`relative flex flex-col rounded-[32px] p-7 sm:p-8 ${pro ? "site-invert bg-ink text-pearl shadow-[0_40px_80px_-40px_rgb(0_0_0/0.6)] lg:-my-4 lg:py-12" : "bg-surface"}`}
            >
              <div className="flex items-center justify-between gap-3">
                <h3 id={`plan-${plan.id}`} className="m-0 font-display text-[24px] font-bold">
                  {t(`${plan.id}.name`)}
                </h3>
                {pro ? (
                  <span className="site-offer-fill rounded-pill px-3 py-1 text-[13px] font-semibold">
                    {t("recommended")}
                  </span>
                ) : null}
              </div>
              <p className="mt-1 mb-0 text-[15px] text-text-secondary">{t(`${plan.id}.for`)}</p>
              <p
                className={`mt-6 mb-0 font-display text-[44px] leading-none font-bold tracking-[-0.03em] ${pro ? "site-offer-text" : ""}`}
              >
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
                href={START_HREF}
                className={`mt-auto inline-flex min-h-[54px] items-center justify-center rounded-pill px-6 text-center text-[17px] font-semibold transition-transform duration-150 ease-out active:scale-[0.97] ${pro ? "site-offer-fill" : "bg-pearl text-ink"}`}
              >
                {t(`${plan.id}.cta`)}
              </a>
            </li>
          );
        })}
      </ul>

      <p className="mx-auto mt-10 mb-0 max-w-[36em] text-[17px] text-text-secondary">{t("sub")}</p>
      <p className="mt-2 mb-0 text-sm text-text-tertiary">{t("fine")}</p>
    </div>
  );
}

function Check() {
  return (
    <span
      aria-hidden="true"
      className="site-offer-fill mt-[1px] grid size-[22px] flex-none place-items-center rounded-full"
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
