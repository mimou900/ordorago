"use client";

// The offers (decision 61, docs/design/pricing-offer.html): Pro, Personalised and Multi-branch,
// monthly, for 1 year or for 2 years. The full amount and the later price are always shown, and
// there is no countdown (rule 10). The free days come before any price (decision 80). Every button starts the free days; nothing is paid here.
// The personalised look is not built yet, so it says "Soon".
import {
  DESIGN_ONCE,
  EXTRA_MONTHS,
  MANY_BRANCHES,
  branchPrice,
  priceOf,
  PRICES,
  saving,
  TERMS,
  TRIAL_DAYS,
  type PaidPlan,
  type Term,
} from "@ordorago/shared/plan";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useSiteLinks } from "../links";
import { PhoneShot, shotLocale } from "./screens";
import "./pricing.css";

const EUROS = {
  style: "currency",
  currency: "EUR",
  currencyDisplay: "narrowSymbol",
  maximumFractionDigits: 0,
} as const;
const WORD = { month: "month", year: "year", "two-years": "two" } as const;
const FEWEST = 2;
const MOST = 20;

/** An example restaurant; its dish is drawn on the server, so the drawings are not in the JS. */
export interface Example {
  id: "kebab" | "cafe" | "sushi";
  colours: { card: string; ink: string; plate: string; sign: string };
  dish: ReactNode;
}

export function Pricing({ examples }: { examples: Example[] }) {
  const t = useTranslations("site.home.pricing");
  const locale = shotLocale(useLocale());
  const [term, setTerm] = useState<Term>("two-years");
  const [branches, setBranches] = useState(3);
  const [shown, setShown] = useState(0);
  const phone = useRef<HTMLDivElement>(null);
  const example = examples[shown] as Example;
  const euros = useEuros();

  const show = (i: number) => {
    setShown(i);
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    phone.current?.animate?.(
      [{ transform: "translateY(26px) scale(0.96)" }, { transform: "none" }],
      { duration: 320, easing: "cubic-bezier(0.2, 0.9, 0.3, 1)" },
    );
  };

  return (
    <>
      <div className="offer-top site-dark">
        <img
          src="/site/closing.webp"
          alt=""
          width={1254}
          height={1254}
          loading="lazy"
          decoding="async"
        />
        <div className="offer-wide">
          <h2 id="pricing-title">{t("title", { count: TRIAL_DAYS })}</h2>
          <p className="offer-sub">
            {t(`${WORD[term]}Sub`, { price: euros(PRICES.pro[term]), count: EXTRA_MONTHS })}
          </p>
          <div role="group" aria-label={t("length")} className="offer-terms">
            {TERMS.map((id) => (
              <button key={id} type="button" aria-pressed={term === id} onClick={() => setTerm(id)}>
                {t(WORD[id])}
                {id === "two-years" ? <small>{t("extra", { count: EXTRA_MONTHS })}</small> : null}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="offer-wide">
        <ul className="offer-plans">
          <Plan id="pro" term={term} className="site-offer-card">
            <div className="offer-scene">
              <PhoneShot
                locale={locale}
                screens={["preparing"]}
                active="preparing"
                className="offer-shot"
              />
            </div>
            <p className="offer-main">
              {t("proWhat")}
              <span>{t("proMore")}</span>
            </p>
          </Plan>
          <Plan
            id="own"
            term={term}
            style={
              {
                "--color-ink": example.colours.card,
                "--color-pearl": example.colours.ink,
                "--color-text-secondary": example.colours.ink,
                background: example.colours.card,
                color: example.colours.ink,
              } as CSSProperties
            }
          >
            <div className="offer-scene" aria-hidden="true">
              <div
                ref={phone}
                className="offer-phone"
                style={{ background: example.colours.plate, color: example.colours.sign }}
              >
                <b className="offer-brand">{t(`examples.${example.id}.name`)}</b>
                <div className="offer-dish">{example.dish}</div>
                <b className="offer-number">34</b>
                <span>{t("preparing")}</span>
                <span
                  className="offer-message"
                  style={{ background: example.colours.sign, color: example.colours.plate }}
                >
                  {t(`examples.${example.id}.message`)}
                </span>
              </div>
            </div>
            <div className="offer-main">
              {t("ownWhat")}
              <span>
                {t("ownMore")} <i>{t("soon")}</i>
              </span>
            </div>
            <div role="group" aria-label={t("another")} className="offer-looks">
              {examples.map((e, i) => (
                <button key={e.id} type="button" aria-pressed={i === shown} onClick={() => show(i)}>
                  {t(`examples.${e.id}.kind`)}
                </button>
              ))}
            </div>
          </Plan>
          <Plan id="multi" term={term} branches={branches} className="site-dark offer-dark">
            <div className="offer-scene offer-screens">
              {[0, 1, 2].map((i) => (
                <img
                  key={i}
                  src={`/site/screens/${locale}/counter.webp`}
                  alt={i === 2 ? t("counterAlt") : ""}
                  loading="lazy"
                  decoding="async"
                />
              ))}
            </div>
            <p className="offer-main">
              {t("multiWhat")}
              <span>{t("multiMore", { count: MANY_BRANCHES })}</span>
            </p>
            <div role="group" aria-label={t("branchesLabel")} className="offer-count">
              <button
                type="button"
                aria-label={t("fewer")}
                disabled={branches === FEWEST}
                onClick={() => setBranches(branches - 1)}
              >
                <Sign />
              </button>
              <span aria-live="polite">{t("branches", { count: branches })}</span>
              <button
                type="button"
                aria-label={t("more")}
                disabled={branches === MOST}
                onClick={() => setBranches(branches + 1)}
              >
                <Sign plus />
              </button>
            </div>
          </Plan>
        </ul>
        <ul className="offer-sure">
          <li>
            <Icon d="M6 5h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3zM8 3v4M16 3v4M8 14l3 3 5-6" />
            {t("sureFree")}
          </li>
          <li>
            <Icon d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2M20 14v6h-6" />
            {t("sureStand")}
          </li>
          <li>
            <Icon d="M4 12a8 8 0 1 0 3-6.2M4 4v4h4M15 9.5a3.5 3.5 0 1 0 0 5M9 12h4" />
            {t("sureBack")}
          </li>
        </ul>
        <p className="offer-small">{t("small")}</p>
        <p className="offer-fine">{t("fine")}</p>
      </div>
    </>
  );
}

function useEuros() {
  const format = useFormatter();
  return (n: number) => format.number(n, EUROS);
}

function Plan({
  id,
  term,
  branches = 1,
  className = "",
  style,
  children,
}: {
  id: PaidPlan;
  term: Term;
  branches?: number;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const t = useTranslations("site.home.pricing");
  const links = useSiteLinks();
  const euros = useEuros();
  const each = (at: Term) => (id === "multi" ? branchPrice(at, branches) : PRICES[id][at]);
  const now = each(term) * branches;
  const monthly = each("month") * branches;
  const pay = priceOf(id, term, branches);
  return (
    <li
      className={`offer-plan offer-${id} ${className}`}
      style={style}
      aria-labelledby={`plan-${id}`}
    >
      <div className="offer-head">
        <h3 id={`plan-${id}`}>{t(`names.${id}`)}</h3>
        {term === "month" ? null : (
          <span className="offer-save">{t("save", { share: saving(now, monthly) })}</span>
        )}
      </div>
      <p className="offer-price">
        <b>{euros(0)}</b>
        <small>{t("forDays", { count: TRIAL_DAYS })}</small>
      </p>
      <p className="offer-then">
        {t.rich("thenPrice", {
          price: euros(now),
          b: (words) => <b>{words}</b>,
          was: () =>
            term === "month" ? null : (
              <>
                <span className="sr-only">{t("before", { price: euros(monthly) })} </span>
                <s aria-hidden="true">{euros(monthly)}</s>{" "}
              </>
            ),
        })}
      </p>
      <p className="offer-pay">
        {pay.thenYear === null ? (
          pay.once ? (
            t("monthlyDesign", { price: euros(DESIGN_ONCE) })
          ) : (
            t("eachMonth")
          )
        ) : (
          <>
            <b>{t("total", { price: euros(pay.first), count: pay.months })}</b>
            <span>{t("thenYear", { price: euros(pay.thenYear) })}</span>
          </>
        )}
      </p>
      {children}
      <a href={links.start} className="offer-go">
        {t("start")}
      </a>
    </li>
  );
}

const Icon = ({ d }: { d: string }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={d} />
  </svg>
);
const Sign = ({ plus }: { plus?: boolean }) => <Icon d={plus ? "M12 5v14M5 12h14" : "M5 12h14"} />;
