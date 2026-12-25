"use client";

import {
  PAID_PLANS,
  PRICES,
  priceOf,
  TERMS,
  type PaidPlan,
  type Term,
} from "@ordorago/shared/plan";
import { useFormatter, useTranslations } from "next-intl";
import { useState, type CSSProperties } from "react";
import type { Drawn } from "@/owner/look";
import { Dish } from "@/owner/Shop";

const EUROS = {
  style: "currency",
  currency: "EUR",
  currencyDisplay: "narrowSymbol",
  maximumFractionDigits: 0,
} as const;
const TERM_WORD = { month: "month", year: "year", "two-years": "two" } as const;

/** Paying itself waits for the Stripe account (decision 65): the page says so. */
export function Plans({
  name,
  look,
  starts,
}: {
  name: string;
  look: Drawn;
  starts: string | null;
}) {
  const t = useTranslations("plans");
  const format = useFormatter();
  const euros = (n: number) => format.number(n, EUROS);
  const [term, setTerm] = useState<Term>("two-years");
  const [plan, setPlan] = useState<PaidPlan>("own");
  const price = priceOf(plan, term);
  const colours = { "--shop-card": look.card, "--shop-ink": look.ink } as CSSProperties;

  return (
    <div className="shop-page plans" style={colours}>
      <main id="main">
        <div className="plans-head">
          <h1>{t("title")}</h1>
          <a href="/owner" className="plans-close" aria-label={t("close")}>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </a>
        </div>
        <fieldset className="plans-terms">
          <legend className="sr-only">{t("length")}</legend>
          {TERMS.map((id) => (
            <label key={id}>
              <input
                type="radio"
                name="term"
                className="sr-only"
                checked={term === id}
                onChange={() => setTerm(id)}
              />
              <span>{t(TERM_WORD[id])}</span>
            </label>
          ))}
        </fieldset>
        <fieldset className="plans-cards">
          <legend className="sr-only">{t("see")}</legend>
          {PAID_PLANS.map((id) => (
            <label key={id} className={`plan-card plan-${id}`}>
              <input
                type="radio"
                name="plan"
                className="sr-only"
                checked={plan === id}
                onChange={() => setPlan(id)}
              />
              <span className="plan-words">
                <b className="plan-name">{t(`names.${id}`)}</b>
                <span className="plan-price">
                  {term === "month" ? null : (
                    <>
                      <span className="sr-only">
                        {t("before", { price: euros(PRICES[id].month) })}
                      </span>
                      <s aria-hidden="true">{euros(PRICES[id].month)}</s>
                    </>
                  )}
                  <b>{euros(PRICES[id][term])}</b>
                  <small>{t(id === "multi" ? "aBranch" : "aMonth")}</small>
                </span>
                <span className="plan-what">{t(id)}</span>
              </span>
              <span className="plan-picture" aria-hidden="true">
                {id === "multi" ? <Phone back /> : null}
                {id === "own" ? (
                  <span className="plan-phone" style={{ background: look.plate, color: look.sign }}>
                    <span>{name.split(" ")[0]?.slice(0, 11)}</span>
                    <Dish art={look.art} />
                    <b>34</b>
                  </span>
                ) : (
                  <Phone />
                )}
                <svg
                  className="plan-tick"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="m5 13 4.5 4.5L19 7" />
                </svg>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="plans-end">
          <div aria-live="polite">
            <p className="plans-sum">
              <b>{euros(price.first)}</b>
              {plan === "multi" ? <span>{t("aBranch")}</span> : null}
              {starts ? <span>{starts}</span> : null}
              {term === "month" ? null : <span>{t("covers", { count: price.months })}</span>}
            </p>
            <p className="m-0">
              {price.thenYear !== null
                ? t("thenYear", { price: euros(price.thenYear) })
                : t("thenMonth")}
            </p>
            {price.once ? <p className="m-0">{t("design", { price: euros(price.once) })}</p> : null}
            <p className="m-0 text-text-secondary">{t("vat")}</p>
          </div>
          <div className="plans-go">
            <p className="m-0 font-semibold">{t("soon")}</p>
            <a href="/owner" className="shop-second">
              {t("stay")}
            </a>
          </div>
        </div>
      </main>
    </div>
  );
}

const Phone = ({ back }: { back?: boolean }) => (
  <span className="plan-phone" data-back={back || undefined}>
    <b>34</b>
    <i />
  </span>
);
