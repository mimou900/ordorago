"use client";

import {
  EXTRA_MONTHS,
  PAID_PLANS,
  PRICES,
  priceOf,
  saving,
  TERMS,
  TRIAL_DAYS,
  type PaidPlan,
  type Term,
} from "@ordorago/shared/plan";
import { useFormatter, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, type CSSProperties } from "react";
import { ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import type { Drawn } from "@/owner/look";
import { Dish } from "@/owner/Shop";

const EUROS = {
  style: "currency",
  currency: "EUR",
  currencyDisplay: "narrowSymbol",
  maximumFractionDigits: 0,
} as const;
const TERM_WORD = { month: "month", year: "year", "two-years": "two" } as const;

/** What the server says about paying (decision 71); null on a server from before it. */
export interface PlanBilling {
  ready: boolean;
  freeDays: boolean;
  chosen: { plan: PaidPlan; term: Term } | null;
}

/** Choosing a plan. The card itself is given on Stripe's own page, never here. */
export function Plans({
  name,
  several = false,
  look,
  starts,
  orgId,
  billing,
  next = null,
}: {
  name: string;
  /** They own more than one: say which one this is for, before they pay. */
  several?: boolean;
  look: Drawn;
  starts: string | null;
  orgId: string;
  billing: PlanBilling | null;
  /** While signing up: the step after this one. */
  next?: string | null;
}) {
  const t = useTranslations("plans");
  const format = useFormatter();
  const euros = (n: number) => format.number(n, EUROS);
  const [term, setTerm] = useState<Term>(billing?.chosen?.term ?? "two-years");
  const [plan, setPlan] = useState<PaidPlan>(billing?.chosen?.plan ?? "own");
  const price = priceOf(plan, term);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const byCard = billing?.ready === true && plan !== "multi";
  // Said even before cards open: with prices alone, owners think they must pay now (decision 80)
  const free = billing?.freeDays === true;
  const first = euros(price.first + price.once);

  async function choose() {
    setBusy(true);
    setFailed(false);
    try {
      const { url } = await api<{ url: string | null }>(`/v1/organizations/${orgId}/billing`, {
        method: "POST",
        body: { plan, term, freeDays: billing?.freeDays ?? false },
      });
      if (url) window.location.assign(url);
      else if (next) router.push(next);
      else {
        router.push(`/owner/plans?restaurant=${orgId}&mine=1`);
        router.refresh();
      }
    } catch {
      setFailed(true);
      setBusy(false);
      // The free days may have changed since the page opened: show what is true now
      router.refresh();
    }
  }
  const was = (id: PaidPlan) =>
    term === "month" ? null : (
      <>
        <span className="sr-only">{t("before", { price: euros(PRICES[id].month) })} </span>
        <s aria-hidden="true">{euros(PRICES[id].month)}</s>{" "}
      </>
    );
  const colours = { "--shop-card": look.card, "--shop-ink": look.ink } as CSSProperties;

  return (
    <div className="shop-page plans" style={colours}>
      <main id="main">
        <div className="plans-head">
          <h1>
            {free
              ? starts
                ? t("freeUntil", { date: starts })
                : t("freeTitle", { count: TRIAL_DAYS })
              : t(next ? "pick" : "title")}
          </h1>
          <a href={next ?? "/owner"} className="plans-close" aria-label={t("close")}>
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
        {several ? <p className="m-0 font-semibold">{name}</p> : null}
        {free ? <p className="plans-free">{t("freeSub")}</p> : null}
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
              <span>
                {t(TERM_WORD[id])}
                {id === "two-years" ? <small>{t("extra", { count: EXTRA_MONTHS })}</small> : null}
              </span>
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
                <span className="plan-head">
                  <b className="plan-name">{t(`names.${id}`)}</b>
                  {term === "month" ? null : (
                    <span className="plan-save">
                      {t("save", { share: saving(PRICES[id][term], PRICES[id].month) })}
                    </span>
                  )}
                </span>
                {free ? (
                  <>
                    <span className="plan-price">
                      <b>{euros(0)}</b>
                      <small>
                        {starts
                          ? t("untilDay", { date: starts })
                          : t("forDays", { count: TRIAL_DAYS })}
                      </small>
                    </span>
                    <span className="plan-then">
                      {t.rich(id === "multi" ? "thenBranch" : "thenPrice", {
                        price: euros(PRICES[id][term]),
                        b: (words) => <b>{words}</b>,
                        was: () => was(id),
                      })}
                    </span>
                  </>
                ) : (
                  <span className="plan-price">
                    {was(id)}
                    <b>{euros(PRICES[id][term])}</b>
                    <small>{t(id === "multi" ? "aBranch" : "aMonth")}</small>
                  </span>
                )}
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
              {free ? (
                <>
                  <b>{euros(0)}</b>
                  <span>{t("today")}</span>
                  <span>
                    {starts
                      ? t("firstOn", { price: first, date: starts })
                      : t("firstAfter", { price: first })}
                  </span>
                  {plan === "multi" ? <span>{t("aBranch")}</span> : null}
                </>
              ) : (
                <>
                  <b>{euros(price.first)}</b>
                  {plan === "multi" ? <span>{t("aBranch")}</span> : null}
                  {starts ? <span>{starts}</span> : null}
                </>
              )}
              {term === "month" ? null : (
                <span>{t("covers", { count: term === "two-years" ? 24 : 12 })}</span>
              )}
              {term === "two-years" ? <span>{t("extra", { count: EXTRA_MONTHS })}</span> : null}
            </p>
            <p className="m-0">
              {price.thenYear !== null
                ? t("thenYear", { price: euros(price.thenYear) })
                : t("thenMonth", { price: euros(PRICES[plan].month) })}
            </p>
            {price.once ? (
              <p className="m-0">{t(free ? "designIn" : "design", { price: euros(price.once) })}</p>
            ) : null}
            <p className="m-0 text-text-secondary">{t("vat")}</p>
          </div>
          <div className="plans-go">
            {billing ? (
              <>
                {byCard ? (
                  free ? (
                    <p className="m-0 font-semibold">{t("safe")}</p>
                  ) : null
                ) : (
                  <p className="m-0 font-semibold">
                    {t(plan === "multi" ? "call" : free ? "noCard" : "soon")}
                  </p>
                )}
                <button type="button" className="shop-go" disabled={busy} onClick={choose}>
                  {byCard
                    ? t(free ? "addCard" : "pay")
                    : free && next
                      ? t("startFree", { count: TRIAL_DAYS })
                      : t("choose", { plan: t(`names.${plan}`) })}
                </button>
                {failed ? <ErrorText alert>{t("error")}</ErrorText> : null}
              </>
            ) : (
              <p className="m-0 font-semibold">{t("soon")}</p>
            )}
            <a href={next ?? "/owner"} className="shop-second">
              {t(next ? (free && byCard ? "withoutCard" : "later") : "stay")}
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
