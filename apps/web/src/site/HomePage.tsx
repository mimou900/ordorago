// ordorago.com home page, for restaurant owners. One idea per section, lots of air, no boxes:
// the promise and a phone that plays the customer's journey, three steps, six real screens in
// a row that slides sideways as the page scrolls, a demo with one button to press, the
// comparison, the offers (founding offer: 30 days of Pro free), the staff, privacy, questions
// and the demo request. "Start free" leads to the account sign-up. No invented numbers or
// customer logos (CLAUDE.md rule 10). Lime only on READY (rule 8). Light and dark mode.
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { BookForm } from "./home/BookForm";
import { DemoSimulator, OrderPage } from "./home/DemoSimulator";
import {
  Banner,
  ComingPicture,
  CounterScreen,
  IslandOpen,
  LockScreen,
  NUMBER,
  OrderCard,
  OtherApp,
  Phone,
} from "./home/Devices";
import { HeroPhone } from "./home/HeroPhone";
import { Pricing } from "./home/Pricing";
import { START_HREF } from "./links";
import { PrivacyShowcase, StaffShowcase } from "./home/Showcases";
import { HorizontalScroll, Parallax, Reveal, ScrollMarquee } from "./home/Scroll";
import { StickyCta } from "./home/StickyCta";
import { SiteFrame } from "./SiteFrame";

const STEPS = ["scan", "sit", "ring"] as const;
const SURFACES = ["lock", "island", "browser", "counter", "language", "coming"] as const;
const ROWS = ["buy", "range", "lost", "coming"] as const;
const FAQ = ["after", "app", "noPhone", "locked", "pos", "languages"] as const;

const primary =
  "inline-flex min-h-[54px] items-center justify-center rounded-pill bg-pearl px-8 text-[17px] font-semibold text-ink transition-transform duration-150 ease-out active:scale-[0.97]";
const h2Class =
  "m-0 font-display text-[34px] leading-[1.05] font-bold tracking-[-0.03em] text-balance sm:text-[52px]";
const lead = "m-0 text-[18px] leading-relaxed text-text-secondary sm:text-[20px]";

export function HomePage() {
  const t = useTranslations("site.home");
  return (
    <SiteFrame wide cta={{ href: START_HREF, label: t("ctaStart") }}>
      {/* Hero: the promise, then the phone that shows it */}
      <div className="grid items-center gap-16 text-center lg:grid-cols-[1.15fr_0.85fr] lg:gap-10 lg:text-start">
        <div className="flex flex-col items-center lg:items-start">
          <a
            href="#pricing"
            className="inline-flex min-h-11 items-center gap-2.5 rounded-pill bg-surface px-4 text-[14px] font-semibold sm:text-[15px]"
          >
            <span aria-hidden="true" className="size-2 rounded-full bg-pearl" />
            {t("offerBadge")}
          </a>
          <h1 className="mt-4 mb-0 max-w-[14em] font-display text-[44px] leading-[1] font-bold tracking-[-0.025em] sm:tracking-[-0.04em] text-balance [overflow-wrap:anywhere] sm:text-[68px] xl:text-[76px]">
            {t("title")} <span className="text-text-secondary">{t("titleLine2")}</span>
          </h1>
          <p className={`${lead} mt-6 max-w-[30em]`}>{t("lede")}</p>
          <div id="hero-cta" className="mt-9 flex flex-col items-center gap-5 sm:flex-row">
            <a href={START_HREF} className={primary}>
              {t("ctaStart")}
            </a>
            <a
              href="#demo"
              className="inline-flex min-h-11 items-center gap-2 text-[17px] font-semibold text-pearl hover:underline"
            >
              {t("ctaDemo")}
              <Arrow />
            </a>
          </div>
          <p className="mt-5 mb-0 text-sm text-text-tertiary">{t("heroNote")}</p>
        </div>
        <section aria-label={t("hero.stepsLabel")} className="relative">
          {/* The order number, huge, drifting behind the phone */}
          <Parallax
            speed={0.25}
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            <span
              aria-hidden="true"
              className="font-display text-[clamp(150px,34vw,360px)] leading-none font-bold tracking-[-0.06em] text-surface select-none"
            >
              {NUMBER}
            </span>
          </Parallax>
          <div className="relative">
            <HeroPhone />
          </div>
        </section>
      </div>

      {/* The promise, in giant words that slide as the page scrolls */}
      <div className="mt-24 sm:mt-36">
        <ScrollMarquee items={(["a", "b", "c", "d"] as const).map((k) => t(`marquee.${k}`))} />
      </div>

      {/* How it works, in three steps */}
      <Section id="how" title={t("how.title")}>
        <ol className="m-0 mt-14 grid list-none gap-12 p-0 sm:grid-cols-3 sm:gap-8">
          {STEPS.map((step, n) => (
            <li key={step} className="flex flex-col items-center">
              <span
                aria-hidden="true"
                className="font-display text-[64px] leading-none font-bold text-text-tertiary sm:text-[80px]"
              >
                {n + 1}
              </span>
              <h3 className="mt-4 mb-0 font-display text-[24px] font-bold">
                {t(`how.${step}.title`)}
              </h3>
              <p className="mt-2 mb-0 max-w-[18em] text-[17px] text-text-secondary">
                {t(`how.${step}.body`)}
              </p>
            </li>
          ))}
        </ol>
      </Section>

      {/* Six real screens in a row that slides sideways as the page scrolls */}
      <section
        id="screens"
        aria-labelledby="screens-title"
        className="mx-[calc(50%-50vw)] mt-32 scroll-mt-24 sm:mt-44"
      >
        <HorizontalScroll label={t("surfaces.title")}>
          <div className="flex w-[min(80vw,420px)] flex-none snap-start flex-col justify-center text-start">
            <h2 id="screens-title" className={h2Class}>
              {t("surfaces.title")}
            </h2>
            <p className={`${lead} mt-4`}>{t("surfaces.sub")}</p>
          </div>
          {SURFACES.map((s) => (
            <div
              key={s}
              className="flex w-[min(80vw,380px)] flex-none snap-start flex-col items-center text-center"
            >
              <div
                aria-hidden="true"
                className="relative flex h-[min(62vh,560px)] items-center justify-center"
              >
                <span className="site-glow absolute -inset-6" />
                <SurfaceVisual surface={s} />
              </div>
              <h3 className="mt-6 mb-0 font-display text-[24px] font-bold sm:text-[28px]">
                {t(`surfaces.${s}.title`)}
              </h3>
              <p className="mt-2 mb-0 max-w-[20em] text-[16px] text-text-secondary sm:text-[17px]">
                {t(`surfaces.${s}.body`)}
              </p>
            </div>
          ))}
        </HorizontalScroll>
      </section>

      {/* The live demo */}
      <Section id="demo" title={t("demo.title")}>
        <DemoSimulator />
      </Section>

      {/* Buzzer pagers against the customer's own phone */}
      <Section id="compare" title={t("compare.title")}>
        <div className="mx-auto mt-14 grid max-w-[860px] grid-cols-2 gap-x-6 text-start sm:gap-x-16">
          <p className="m-0 font-display text-[18px] font-bold text-text-tertiary sm:text-[22px]">
            {t("compare.colPagers")}
          </p>
          <p className="m-0 font-display text-[18px] font-bold sm:text-[22px]">
            {t("compare.colUs")}
          </p>
          <dl className="col-span-2 m-0 mt-6 grid grid-cols-2 gap-x-6 gap-y-7 sm:gap-x-16">
            {ROWS.map((row) => (
              <div key={row} className="col-span-2 grid grid-cols-subgrid">
                <dt className="sr-only">{t(`compare.rows.${row}.label`)}</dt>
                <dd className="m-0 flex items-start gap-2.5 text-[16px] text-text-secondary sm:text-[19px]">
                  <Mark ok={false} />
                  {t(`compare.rows.${row}.pagers`)}
                </dd>
                <dd className="m-0 flex items-start gap-2.5 text-[16px] font-semibold sm:text-[19px]">
                  <Mark ok />
                  {t(`compare.rows.${row}.us`)}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </Section>

      {/* The offers */}
      <Section id="pricing" title={t("pricing.title")}>
        <Pricing />
      </Section>

      {/* For the staff */}
      <Section id="staff" title={t("staff.title")}>
        <StaffShowcase />
      </Section>

      {/* Privacy */}
      <Section id="privacy" title={t("privacy.title")}>
        <PrivacyShowcase />
      </Section>

      <Section id="faq" title={t("faq.title")}>
        <div className="mx-auto mt-12 max-w-[760px] text-start">
          {FAQ.map((item) => (
            <details key={item} className="group border-b border-divider">
              <summary className="flex min-h-[72px] cursor-pointer list-none items-center justify-between gap-4 font-display text-[19px] font-bold [&::-webkit-details-marker]:hidden">
                {t(`faq.${item}.q`)}
                <span
                  aria-hidden="true"
                  className="text-2xl font-medium text-text-secondary transition-transform duration-150 ease-out group-open:rotate-45"
                >
                  +
                </span>
              </summary>
              <p className="m-0 mb-6 max-w-[640px] text-[17px] text-text-secondary">
                {t(`faq.${item}.a`)}
              </p>
            </details>
          ))}
        </div>
      </Section>

      <section
        id="book"
        aria-labelledby="book-title"
        className="mt-32 grid scroll-mt-24 items-start gap-12 sm:mt-44 lg:grid-cols-2 lg:gap-20"
      >
        <div className="text-center lg:text-start">
          <h2 id="book-title" className={h2Class}>
            {t("book.title")}
          </h2>
          <p className={`${lead} mt-5`}>{t("book.sub")}</p>
          <ul className="mx-auto mt-8 mb-0 flex w-fit list-none flex-col gap-3 p-0 text-start text-text-secondary lg:mx-0">
            {(["pointReply", "pointCommit", "pointPilot"] as const).map((p) => (
              <li key={p} className="flex items-start gap-2.5">
                <Mark ok />
                {t(`book.${p}`)}
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-[32px] bg-surface p-6 sm:p-10">
          <BookForm />
        </div>
      </section>

      <StickyCta text={t("sticky.text")} cta={t("sticky.cta")} />
    </SiteFrame>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="mt-32 scroll-mt-24 text-center sm:mt-44"
    >
      <Reveal>
        <h2 id={`${id}-title`} className={`${h2Class} mx-auto max-w-[16em]`}>
          {title}
        </h2>
      </Reveal>
      {children}
    </section>
  );
}

function SurfaceVisual({ surface }: { surface: (typeof SURFACES)[number] }) {
  const t = useTranslations("site.home");
  const th = useTranslations("site.home.hero");
  const td = useTranslations("site.home.demo");
  const size = "h-[min(56vh,520px)]";
  switch (surface) {
    case "lock":
      return (
        <Phone className="relative" size={size}>
          <LockScreen date={th("date")}>
            <Banner now={th("now")} />
            <OrderCard state="ready" action={<ComingPicture label={td("coming")} />} />
          </LockScreen>
        </Phone>
      );
    case "island":
      return (
        <Phone
          className="relative"
          size={size}
          island={
            <IslandOpen state="ready" action={<ComingPicture label={td("coming")} onInk />} />
          }
        >
          <OtherApp label={td("otherApp")} />
        </Phone>
      );
    case "browser":
      return (
        <Phone className="relative" size={size}>
          <OrderPage stage="ready" />
        </Phone>
      );
    case "counter":
      return (
        <div className="relative w-[min(78vw,360px)]">
          <CounterScreen preparing={["036", "037", "039"]} ready={["031", NUMBER]} large />
        </div>
      );
    case "language":
      return (
        <div className="relative flex w-[min(76vw,320px)] flex-col gap-3">
          {(["en", "fr", "lt"] as const).map((l, n) => (
            <span
              key={l}
              lang={l}
              className={`site-dark flex items-center gap-3 rounded-[22px] bg-surface px-4 py-3.5 text-start text-[16px] font-semibold text-pearl ${n === 1 ? "ms-8" : n === 2 ? "ms-16" : ""}`}
            >
              <span className="rounded-md bg-pearl px-1.5 py-0.5 text-[12px] font-bold text-ink uppercase">
                {l}
              </span>
              {t(`surfaces.samples.${l}`)}
            </span>
          ))}
        </div>
      );
    case "coming":
      return (
        <div className="site-dark relative flex w-[min(70vw,280px)] flex-col gap-4 rounded-[28px] bg-surface p-6 text-start text-pearl">
          <span className="font-display text-[72px] leading-none font-bold">{NUMBER}</span>
          <span className="flex items-center gap-2 text-text-secondary">
            <span className="size-3 rounded-full bg-pearl" />
            {td("statusReady")}
          </span>
          <span className="site-bounce self-start rounded-pill bg-pearl px-3.5 py-1.5 font-semibold text-ink">
            {td("onTheWay")}
          </span>
        </div>
      );
  }
}

function Arrow() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="rtl:-scale-x-100"
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

function Mark({ ok }: { ok: boolean }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`mt-[3px] flex-none ${ok ? "" : "text-coral"}`}
    >
      {ok ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : <path d="M7 7l10 10M17 7L7 17" />}
    </svg>
  );
}
