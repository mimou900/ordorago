// ordorago.com home page (docs/design/website-home.html), written for restaurant owners and
// built like the Gulf pager sites that convert (Jaaz, Bajri, Kyo): a phone in the hero, a demo
// the visitor plays, a head-to-head with buzzer pagers, then one ask: book a demo. No prices
// yet, and no invented numbers or customer logos (CLAUDE.md rule 10). Lime only on READY.
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { BookForm } from "./home/BookForm";
import { DemoSimulator } from "./home/DemoSimulator";
import { Statement } from "./home/Statement";
import { StickyCta } from "./home/StickyCta";
import { SiteFrame } from "./SiteFrame";

const USES = ["takeaway", "foodCourts", "coffee", "bakeries", "streetFood", "events"] as const;
const PROOF = ["apps", "buzzers", "tap", "eu"] as const;
const ROWS = ["buy", "range", "lost", "clean", "language", "coming"] as const;
const STEPS = ["scan", "number", "ring"] as const;
const STAFF = ["ready", "undo", "recall", "offline", "counter", "setup"] as const;
const PRIVACY = ["names", "deleted", "eu"] as const;
const FAQ = ["app", "noPhone", "locked", "pos", "languages"] as const;

const primary =
  "inline-flex min-h-[54px] items-center justify-center rounded-pill bg-pearl px-7 text-[17px] font-semibold text-ink transition-transform duration-150 ease-out active:scale-[0.97]";
const ghost =
  "inline-flex min-h-[54px] items-center justify-center rounded-pill border-[1.5px] border-control-border px-7 text-[17px] font-semibold text-pearl hover:border-text-tertiary";
const kickerClass = "m-0 mb-3 text-sm font-bold tracking-[0.06em] text-text-secondary uppercase";
const h2Class =
  "m-0 max-w-[780px] font-display text-[32px] leading-[1.05] font-bold tracking-[-0.02em] sm:text-[48px]";

export function HomePage() {
  const t = useTranslations("site.home");
  return (
    <SiteFrame wide cta={{ href: "#book", label: t("ctaPrimary") }}>
      {/* Hero */}
      <div className="grid items-center gap-12 lg:grid-cols-[1.1fr_0.9fr]">
        <div>
          <p className="m-0 inline-flex items-center gap-2 rounded-pill border border-border px-3.5 py-1.5 text-sm font-semibold text-text-secondary">
            <span aria-hidden="true" className="size-2 rounded-full bg-pearl" />
            {t("eyebrow")}
          </p>
          <h1 className="mt-6 mb-0 font-display text-[44px] leading-[1] font-bold tracking-[-0.03em] [overflow-wrap:anywhere] sm:text-[68px]">
            {t("title")}
            <span className="block text-text-secondary">{t("titleLine2")}</span>
          </h1>
          <p className="mt-6 mb-0 max-w-[36em] text-[19px] leading-relaxed text-text-on-ink-card">
            {t("lede")}
          </p>
          <div id="hero-cta" className="mt-8 flex flex-wrap gap-3">
            <a href="#book" className={primary}>
              {t("ctaPrimary")}
            </a>
            <a href="#demo" className={ghost}>
              {t("ctaDemo")}
            </a>
          </div>
          <p className="mt-4 mb-0 text-sm text-text-secondary">{t("heroNote")}</p>
        </div>
        <HeroPhone />
      </div>

      <ul aria-label={t("uses.label")} className="m-0 mt-16 flex list-none flex-wrap gap-2.5 p-0">
        {USES.map((use) => (
          <li
            key={use}
            className="rounded-pill border border-border bg-surface px-4 py-2.5 text-[15px] font-semibold"
          >
            {t(`uses.${use}`)}
          </li>
        ))}
      </ul>

      <div className="mt-24 mb-10">
        <Statement text={t("statement")} />
      </div>

      {/* The live demo */}
      <Section id="demo" kicker={t("demo.kicker")} title={t("demo.title")}>
        <div className="mt-8">
          <DemoSimulator />
        </div>
      </Section>

      {/* True statements only, until pilot results can replace them */}
      <ul
        aria-label={t("proof.label")}
        className="m-0 mt-20 grid list-none gap-px overflow-hidden rounded-card border border-divider bg-divider p-0 sm:grid-cols-2 lg:grid-cols-4"
      >
        {PROOF.map((item) => (
          <li key={item} className="bg-ink px-6 py-6">
            <b className="block font-display text-[22px] font-bold">{t(`proof.${item}.title`)}</b>
            <span className="mt-1 block text-[15px] text-text-secondary">
              {t(`proof.${item}.body`)}
            </span>
          </li>
        ))}
      </ul>

      <Section id="compare" kicker={t("compare.kicker")} title={t("compare.title")}>
        <div className="mt-10 overflow-x-auto rounded-[28px] border border-border">
          <table className="w-full min-w-[620px] border-collapse">
            <thead>
              <tr>
                <th scope="col" className="bg-surface px-5 py-4 text-start">
                  <span className="sr-only">{t("compare.colTopic")}</span>
                </th>
                <th
                  scope="col"
                  className="bg-surface px-5 py-4 text-start font-display text-[15px] text-text-secondary"
                >
                  {t("compare.colPagers")}
                </th>
                <th
                  scope="col"
                  className="bg-pearl px-5 py-4 text-start font-display text-[15px] text-ink"
                >
                  {t("compare.colUs")}
                </th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((row) => (
                <tr key={row} className="border-t border-border align-top">
                  <th scope="row" className="w-[26%] px-5 py-4 text-start font-semibold">
                    {t(`compare.rows.${row}.label`)}
                  </th>
                  <td className="px-5 py-4 text-text-secondary">
                    {t(`compare.rows.${row}.pagers`)}
                  </td>
                  <td className="bg-surface px-5 py-4 font-medium">
                    {t(`compare.rows.${row}.us`)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section id="how" kicker={t("steps.kicker")} title={t("steps.title")}>
        <ol
          aria-label={t("steps.label")}
          className="m-0 mt-10 grid list-none gap-6 p-0 md:grid-cols-3"
        >
          {STEPS.map((step, i) => (
            <li key={step} className="border-t-[3px] border-pearl pt-5">
              <span className="font-display text-[15px] font-bold text-text-secondary">
                {t("steps.step", { count: i + 1 })}
              </span>
              <h3 className="mt-1.5 mb-2 font-display text-2xl font-bold">
                {t(`steps.${step}.title`)}
              </h3>
              <p className="m-0 text-text-on-ink-card">{t(`steps.${step}.body`)}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section id="staff" kicker={t("staff.kicker")} title={t("staff.title")} sub={t("staff.sub")}>
        <ul className="m-0 mt-10 grid list-none gap-4 p-0 md:grid-cols-2 lg:grid-cols-3">
          {STAFF.map((item, i) => (
            <li
              key={item}
              className={`rounded-[24px] border p-6 ${i === 0 ? "border-pearl bg-pearl text-ink" : "border-border bg-surface"}`}
            >
              <h3 className="m-0 font-display text-[22px] font-bold">{t(`staff.${item}.title`)}</h3>
              <p className={`mt-2 mb-0 ${i === 0 ? "text-ink" : "text-text-on-ink-card"}`}>
                {t(`staff.${item}.body`)}
              </p>
            </li>
          ))}
        </ul>
      </Section>

      <section
        aria-labelledby="privacy-title"
        className="mt-24 grid items-center gap-10 rounded-[36px] border border-border bg-surface p-7 sm:p-12 lg:grid-cols-[1.1fr_1fr]"
      >
        <div>
          <p className={kickerClass}>{t("privacy.kicker")}</p>
          <h2 id="privacy-title" className={h2Class}>
            {t("privacy.title")}
          </h2>
          <p className="mt-4 mb-0 text-lg text-text-secondary">{t("privacy.sub")}</p>
        </div>
        <ul className="m-0 grid list-none gap-3 p-0">
          {PRIVACY.map((item) => (
            <li key={item} className="rounded-[18px] border border-border bg-ink px-5 py-4">
              <b className="block font-display text-[17px]">{t(`privacy.${item}.title`)}</b>
              <span className="text-[15px] text-text-secondary">{t(`privacy.${item}.body`)}</span>
            </li>
          ))}
        </ul>
      </section>

      <Section id="faq" kicker={t("faq.kicker")} title={t("faq.title")}>
        <div className="mt-8 max-w-[820px]">
          {FAQ.map((item, i) => (
            <details key={item} open={i === 0} className="group border-b border-divider">
              <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 font-display text-[19px] font-bold [&::-webkit-details-marker]:hidden">
                {t(`faq.${item}.q`)}
                <span
                  aria-hidden="true"
                  className="text-2xl font-medium text-text-secondary transition-transform duration-150 ease-out group-open:rotate-45"
                >
                  +
                </span>
              </summary>
              <p className="m-0 mb-5 max-w-[680px] text-text-on-ink-card">{t(`faq.${item}.a`)}</p>
            </details>
          ))}
        </div>
      </Section>

      <section
        id="book"
        aria-labelledby="book-title"
        className="mt-24 grid scroll-mt-24 items-start gap-12 rounded-[36px] border border-border bg-surface p-7 sm:p-12 lg:grid-cols-2"
      >
        <div>
          <p className={kickerClass}>{t("book.kicker")}</p>
          <h2 id="book-title" className={h2Class}>
            {t("book.title")}
          </h2>
          <p className="mt-4 mb-0 text-lg text-text-on-ink-card">{t("book.sub")}</p>
          <ul className="mt-6 mb-0 flex flex-col gap-2 ps-5 text-text-secondary">
            <li>{t("book.pointReply")}</li>
            <li>{t("book.pointCommit")}</li>
            <li>{t("book.pointPilot")}</li>
          </ul>
        </div>
        <BookForm />
      </section>

      <StickyCta text={t("sticky.text")} cta={t("sticky.cta")} />
    </SiteFrame>
  );
}

function Section({
  id,
  kicker,
  title,
  sub,
  children,
}: {
  id: string;
  kicker: string;
  title: string;
  sub?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="mt-24 scroll-mt-24">
      <p className={kickerClass}>{kicker}</p>
      <h2 id={`${id}-title`} className={h2Class}>
        {title}
      </h2>
      {sub ? <p className="mt-4 mb-0 max-w-[640px] text-lg text-text-secondary">{sub}</p> : null}
      {children}
    </section>
  );
}

const check = (
  <svg width="30" height="30" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M5 12.5l4.5 4.5L19 7.5"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** The customer's phone at READY, with what happens around it (an illustration). */
function HeroPhone() {
  const t = useTranslations("site.home");
  const td = useTranslations("site.home.demo");
  const chip =
    "absolute hidden max-w-[230px] items-center gap-2.5 sm:flex rounded-2xl border border-border bg-surface py-2.5 ps-2.5 pe-4 text-sm leading-tight shadow-[0_14px_30px_-14px_rgb(0_0_0/0.8)]";
  const icon = "grid size-9 flex-none place-items-center rounded-[10px] bg-pearl text-ink";
  return (
    <figure
      role="img"
      aria-label={t("hero.label")}
      className="relative m-0 grid h-[560px] place-items-center"
    >
      <span
        aria-hidden="true"
        className="absolute size-[480px] max-w-full rounded-full border border-divider"
      />
      <span
        aria-hidden="true"
        className="absolute size-[340px] rounded-full border border-divider"
      />
      <span
        aria-hidden="true"
        className="relative h-[540px] w-[264px] -rotate-3 rounded-[44px] bg-surface p-[11px] shadow-[0_40px_80px_-30px_rgb(0_0_0/0.9)]"
      >
        <span className="site-ready-screen flex h-full flex-col rounded-[34px] px-5 pt-10 pb-5 text-center">
          <span className="flex items-center gap-2 font-display text-sm font-bold">
            <span className="grid size-8 place-items-center rounded-full bg-ink text-xs text-pearl">
              KH
            </span>
            {td("restaurant")}
          </span>
          <span className="flex flex-1 flex-col items-center justify-center gap-1">
            <span className="mb-2 grid size-[70px] place-items-center rounded-full bg-ink text-pearl">
              {check}
            </span>
            <span className="font-display text-2xl font-bold">{td("readyTitle")}</span>
            <span className="font-display text-[80px] leading-none font-bold">034</span>
            <span className="text-sm font-semibold">{td("where")}</span>
          </span>
          <span className="site-ready-button flex min-h-14 items-center justify-center rounded-pill text-lg font-semibold">
            {td("coming")}
          </span>
        </span>
      </span>
      <span aria-hidden="true" className={`${chip} start-0 top-[178px]`}>
        <span className={icon}>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2z" />
          </svg>
        </span>
        <span>
          <b className="block">{t("hero.chipScan")}</b>
          <span className="text-text-secondary">{t("hero.chipScanSub")}</span>
        </span>
      </span>
      <span aria-hidden="true" className={`${chip} end-0 top-[112px]`}>
        <span className="grid size-9 flex-none place-items-center rounded-[10px] border border-border bg-ink">
          <span className="site-ready-dot size-3 rounded-full" />
        </span>
        <span>
          <b className="block">{t("hero.chipAlert")}</b>
          <span className="text-text-secondary">{t("hero.chipAlertSub")}</span>
        </span>
      </span>
      <span aria-hidden="true" className={`${chip} end-0 top-[408px]`}>
        <span className={icon}>{check}</span>
        <span>
          <b className="block">{t("hero.chipComing")}</b>
          <span className="text-text-secondary">{t("hero.chipComingSub")}</span>
        </span>
      </span>
    </figure>
  );
}
