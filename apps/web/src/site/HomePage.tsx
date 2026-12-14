// ordorago.com home page, for restaurant owners. One idea per section, lots of air, no boxes:
// the promise and a phone that plays the customer's journey, three steps, the real screens
// (lock screen, Dynamic Island, counter TV), a demo with one button to press, then the
// comparison, the staff, privacy, questions and the demo request. No prices yet, no invented
// numbers or customer logos (CLAUDE.md rule 10). Lime only on READY (rule 8).
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { BookForm } from "./home/BookForm";
import { DemoSimulator } from "./home/DemoSimulator";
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
import { StickyCta } from "./home/StickyCta";
import { SiteFrame } from "./SiteFrame";

const STEPS = ["scan", "sit", "ring"] as const;
const SURFACES = ["lock", "island", "counter"] as const;
const ROWS = ["buy", "range", "lost", "coming"] as const;
const STAFF = ["ready", "undo", "recall", "offline", "counter", "setup"] as const;
const PRIVACY = ["names", "deleted", "eu"] as const;
const FAQ = ["app", "noPhone", "locked", "pos", "languages"] as const;

const primary =
  "inline-flex min-h-[54px] items-center justify-center rounded-pill bg-pearl px-8 text-[17px] font-semibold text-ink transition-transform duration-150 ease-out active:scale-[0.97]";
const h2Class =
  "m-0 font-display text-[34px] leading-[1.05] font-bold tracking-[-0.03em] text-balance sm:text-[52px]";
const lead = "m-0 text-[18px] leading-relaxed text-text-secondary sm:text-[20px]";

export function HomePage() {
  const t = useTranslations("site.home");
  return (
    <SiteFrame wide cta={{ href: "#book", label: t("ctaPrimary") }}>
      {/* Hero: the promise, then the phone that shows it */}
      <div className="grid items-center gap-16 text-center lg:grid-cols-[1.15fr_0.85fr] lg:gap-10 lg:text-start">
        <div className="flex flex-col items-center lg:items-start">
          <p className="m-0 text-[15px] font-semibold text-text-secondary">{t("eyebrow")}</p>
          <h1 className="mt-4 mb-0 max-w-[14em] font-display text-[44px] leading-[1] font-bold tracking-[-0.025em] sm:tracking-[-0.04em] text-balance [overflow-wrap:anywhere] sm:text-[68px] xl:text-[76px]">
            {t("title")} <span className="text-text-secondary">{t("titleLine2")}</span>
          </h1>
          <p className={`${lead} mt-6 max-w-[30em]`}>{t("lede")}</p>
          <div id="hero-cta" className="mt-9 flex flex-col items-center gap-5 sm:flex-row">
            <a href="#book" className={primary}>
              {t("ctaPrimary")}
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
        <section aria-label={t("hero.stepsLabel")}>
          <HeroPhone />
        </section>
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

      {/* The real screens, one at a time */}
      <Section id="screens" title={t("surfaces.title")}>
        <div className="mt-16 flex flex-col gap-24 sm:mt-20 sm:gap-32">
          {SURFACES.map((s, n) => (
            <div
              key={s}
              className="grid items-center gap-10 lg:grid-cols-2 lg:gap-20 lg:text-start"
            >
              <div
                aria-hidden="true"
                className={`relative flex justify-center ${n % 2 ? "lg:order-2" : ""}`}
              >
                <span className="site-glow absolute -inset-6 sm:-inset-14" />
                <SurfaceVisual surface={s} />
              </div>
              <div>
                <h3 className="m-0 font-display text-[30px] leading-tight font-bold tracking-[-0.02em] sm:text-[40px]">
                  {t(`surfaces.${s}.title`)}
                </h3>
                <p className={`${lead} mx-auto mt-3 max-w-[22em] lg:mx-0`}>
                  {t(`surfaces.${s}.body`)}
                </p>
              </div>
            </div>
          ))}
        </div>
      </Section>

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

      {/* For the staff */}
      <Section id="staff" title={t("staff.title")}>
        <ul className="m-0 mt-14 grid list-none gap-10 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {STAFF.map((item) => (
            <li key={item} className="flex flex-col items-center">
              <FeatureIcon name={item} />
              <b className="mt-3 block font-display text-[20px]">{t(`staff.${item}.title`)}</b>
              <span className="mt-1 max-w-[18em] text-[16px] text-text-secondary">
                {t(`staff.${item}.body`)}
              </span>
            </li>
          ))}
        </ul>
      </Section>

      {/* Privacy */}
      <Section id="privacy" title={t("privacy.title")}>
        <ul className="m-0 mt-14 grid list-none gap-10 p-0 sm:grid-cols-3">
          {PRIVACY.map((item) => (
            <li key={item} className="flex flex-col items-center">
              <FeatureIcon name={item} />
              <b className="mt-3 block font-display text-[20px]">{t(`privacy.${item}.title`)}</b>
              <span className="mt-1 max-w-[18em] text-[16px] text-text-secondary">
                {t(`privacy.${item}.body`)}
              </span>
            </li>
          ))}
        </ul>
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
      <h2 id={`${id}-title`} className={`${h2Class} mx-auto max-w-[16em]`}>
        {title}
      </h2>
      {children}
    </section>
  );
}

function SurfaceVisual({ surface }: { surface: (typeof SURFACES)[number] }) {
  const th = useTranslations("site.home.hero");
  const td = useTranslations("site.home.demo");
  if (surface === "lock") {
    return (
      <Phone className="relative">
        <LockScreen date={th("date")}>
          <Banner now={th("now")} />
          <OrderCard state="ready" action={<ComingPicture label={td("coming")} />} />
        </LockScreen>
      </Phone>
    );
  }
  if (surface === "island") {
    return (
      <Phone
        className="relative"
        island={<IslandOpen state="ready" action={<ComingPicture label={td("coming")} onInk />} />}
      >
        <OtherApp label={td("otherApp")} />
      </Phone>
    );
  }
  return (
    <div className="relative w-full max-w-[520px]">
      <CounterScreen preparing={["036", "037", "039"]} ready={["031", NUMBER]} large />
    </div>
  );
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

function FeatureIcon({ name }: { name: string }) {
  const paths: Record<string, ReactNode> = {
    ready: <path d="M5 12.5l4.5 4.5L19 7.5" />,
    undo: <path d="M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3" />,
    recall: <path d="M12 7v5l3 2M21 12a9 9 0 11-3-6.7M21 4v5h-5" />,
    offline: (
      <path d="M2 2l20 20M8.5 16.5a5 5 0 017 0M5 12.9a10 10 0 015.2-2.8M19 12.9a10 10 0 00-2-1.5M12 20h.01" />
    ),
    counter: (
      <>
        <rect x="3" y="5" width="18" height="12" rx="2" />
        <path d="M8 21h8M12 17v4" />
      </>
    ),
    setup: (
      <>
        <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z" />
        <path d="M14 14h2v2h-2zM18 18h2v2h-2z" />
      </>
    ),
    names: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21a8 8 0 0116 0M3 3l18 18" />
      </>
    ),
    deleted: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
    eu: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18" />
      </>
    ),
  };
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="text-text-secondary"
    >
      {paths[name]}
    </svg>
  );
}
