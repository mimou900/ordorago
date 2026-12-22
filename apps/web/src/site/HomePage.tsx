// ordorago.com home page, for restaurant owners. A stack of full-width sheets, Ink and Pearl by
// turns: the first screen stays put and each rounded sheet slides over what came before.
// Told with photographs of the real product (home/screens.tsx), one idea per sheet: the READY
// moment, the problem, one order pinned while the page scrolls, the staff tablet, setting up,
// a demo to press, languages, the offers, privacy, questions and the demo request.
// No invented numbers or customer logos (CLAUDE.md rule 10). Lime only on READY and on the
// offers (rule 8).
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { BookForm } from "./home/BookForm";
import { Dashboard } from "./home/Dashboard";
import { DemoSimulator } from "./home/DemoSimulator";
import { HeroMoment } from "./home/HeroMoment";
import { Journey } from "./home/Journey";
import { LanguageDemo } from "./home/LanguageDemo";
import { Pricing } from "./home/Pricing";
import { PrivacyShowcase } from "./home/PrivacyShowcase";
import { Parallax, Reveal, ScrollMarquee } from "./home/Scroll";
import { SetupSteps } from "./home/SetupSteps";
import { Statement } from "./home/Statement";
import { StickyCta } from "./home/StickyCta";
import { START_HREF } from "./links";
import { SiteFrame } from "./SiteFrame";

const ROWS = ["buy", "range", "lost", "coming"] as const;
const FAQ = ["after", "app", "noPhone", "locked", "pos", "languages"] as const;

const h2Class =
  "m-0 font-display text-[40px] leading-[1.02] font-bold tracking-[-0.03em] text-balance md:text-[64px]";
const inner = "mx-auto w-full max-w-[1180px] px-5 md:px-6";

export function HomePage() {
  const t = useTranslations("site.home");
  return (
    <SiteFrame home cta={{ href: START_HREF, label: t("ctaStart") }}>
      {/* The first screen stays behind while the first sheet slides over it */}
      <section
        aria-labelledby="hero-title"
        className="top-0 h-[max(100svh,640px)] overflow-hidden [@media(min-height:640px)]:sticky"
      >
        <div
          className={`${inner} flex h-full flex-col items-center gap-7 pt-[88px] text-center lg:grid lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:gap-10 lg:pt-16 lg:text-start`}
        >
          <div className="flex flex-col items-center lg:items-start">
            <a
              href="#pricing"
              className="inline-flex min-h-11 items-center gap-2.5 rounded-pill bg-surface px-4 text-[14px] font-semibold text-pearl sm:text-[15px]"
            >
              <span
                aria-hidden="true"
                className="site-offer-fill size-2.5 flex-none rounded-full"
              />
              {t("offerBadge")}
            </a>
            <h1
              id="hero-title"
              className="mt-4 mb-0 max-w-[9em] font-display text-[clamp(42px,13vw,58px)] leading-[0.98] font-bold tracking-[-0.035em] text-balance lg:text-[clamp(64px,7vw,96px)]"
            >
              {t("title")}
            </h1>
            <p className="mt-4 mb-0 max-w-[25em] text-[17px] leading-snug text-text-secondary lg:mt-7 lg:text-[21px]">
              {t("lede")}
            </p>
            <div
              id="hero-cta"
              className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 lg:mt-9"
            >
              <a
                href={START_HREF}
                className="inline-flex min-h-[54px] items-center justify-center rounded-pill bg-pearl px-8 text-[17px] font-semibold text-ink transition-transform duration-150 ease-out active:scale-[0.97]"
              >
                {t("ctaStart")}
              </a>
              <a
                href="#demo"
                className="hidden min-h-11 items-center text-[17px] font-semibold text-pearl underline-offset-4 hover:underline sm:inline-flex"
              >
                {t("ctaDemo")}
              </a>
            </div>
          </div>
          <Parallax speed={0.22} className="w-full">
            <HeroMoment alt={t("demo.readyTitle")} />
          </Parallax>
        </div>
      </section>

      {/* The problem, then buzzers against the customer's own phone */}
      <Sheet light id="compare">
        <div className={`${inner} pt-20 pb-16 md:pt-36 md:pb-24`}>
          <Statement text={t("statement")} />
          <h2 id="compare-title" className={`${h2Class} mt-20 max-w-[13em] md:mt-32`}>
            {t("compare.title")}
          </h2>
          <Compare />
        </div>
      </Sheet>

      {/* One order: the phone stays, its screens change */}
      <section
        id="how"
        aria-labelledby="how-title"
        className="site-light relative bg-ink text-pearl"
      >
        <Journey title={t("journey.title")} />
        <p className="m-0 pb-20 text-center text-sm text-text-tertiary">{t("shotsNote")}</p>
      </section>

      {/* The staff tablet */}
      <Sheet id="staff">
        <div className={`${inner} pt-20 pb-20 md:pt-36 md:pb-28`}>
          <h2 id="staff-title" className={`${h2Class} max-w-[12em]`}>
            {t("staff.title")}
          </h2>
          <Dashboard />
          <dl className="m-0 mt-6 grid gap-x-14 border-t border-solid border-border md:mt-0 md:grid-cols-2">
            {(["offline", "recall"] as const).map((key) => (
              <div key={key} className="border-b border-solid border-border py-6">
                <dt className="font-display text-[22px] font-bold">{t(`staff.${key}.title`)}</dt>
                <dd className="m-0 mt-1 text-[17px] text-text-secondary">
                  {t(`staff.${key}.body`)}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </Sheet>

      <Sheet light id="setup">
        <div className={`${inner} py-20 md:py-36`}>
          <h2 id="setup-title" className={h2Class}>
            {t("setup.title")}
          </h2>
          <SetupSteps />
          <p className="mt-12 mb-0 text-[16px] text-text-secondary md:mt-16">{t("setup.note")}</p>
        </div>
      </Sheet>

      {/* Try it, then the languages */}
      <Sheet id="demo">
        <div className={`${inner} pt-20 pb-10 text-center md:pt-36`}>
          <h2 id="demo-title" className={`${h2Class} mx-auto max-w-[12em]`}>
            {t("demo.title")}
          </h2>
          <DemoSimulator />
        </div>
        <ScrollMarquee items={(["a", "b", "c", "d"] as const).map((k) => t(`marquee.${k}`))} />
      </Sheet>
      <section
        id="language"
        aria-labelledby="language-title"
        className="relative bg-ink pt-16 pb-28 text-pearl md:pt-24 md:pb-40"
      >
        <div className={inner}>
          <LanguageDemo title={t("language.title")} />
        </div>
      </section>

      <Sheet light id="pricing">
        <div className={`${inner} py-20 text-center md:py-36`}>
          <h2 id="pricing-title" className={h2Class}>
            {t("pricing.title")}
          </h2>
          <Pricing />
        </div>
      </Sheet>

      <Sheet id="privacy">
        <div className={`${inner} py-20 text-center md:py-36`}>
          <Reveal>
            <h2 id="privacy-title" className={`${h2Class} mx-auto max-w-[13em]`}>
              {t("privacy.title")}
            </h2>
          </Reveal>
          <PrivacyShowcase />
        </div>
      </Sheet>

      <Sheet light id="faq">
        <div
          className={`${inner} py-20 md:grid md:grid-cols-[0.8fr_1.2fr] md:items-start md:gap-16 md:py-36`}
        >
          <h2 id="faq-title" className={`${h2Class} md:sticky md:top-28`}>
            {t("faq.title")}
          </h2>
          <Questions />
        </div>
      </Sheet>

      <Sheet id="book">
        <div className={`${inner} grid items-start gap-10 pt-20 md:grid-cols-2 md:gap-20 md:pt-36`}>
          <div>
            <h2 id="book-title" className={h2Class}>
              {t("book.title")}
            </h2>
            <p className="mt-5 mb-0 text-[18px] leading-relaxed text-text-secondary md:text-[20px]">
              {t("book.sub")}
            </p>
            <ul className="mt-7 mb-0 flex list-none flex-col gap-3 p-0 text-text-secondary">
              {(["pointReply", "pointCommit", "pointPilot"] as const).map((p) => (
                <li key={p} className="flex items-start gap-2.5">
                  <Mark ok />
                  {t(`book.${p}`)}
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-[32px] bg-surface p-5 sm:p-10">
            <BookForm />
          </div>
        </div>
      </Sheet>

      <StickyCta text={t("sticky.text")} cta={t("sticky.cta")} />
    </SiteFrame>
  );
}

/** A full-width sheet that slides over the one before it. `id` names its heading. */
function Sheet({ id, light, children }: { id: string; light?: boolean; children: ReactNode }) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={`relative -mt-9 scroll-mt-6 rounded-t-[36px] bg-ink text-pearl md:-mt-14 md:rounded-t-[56px] ${light ? "site-light" : ""}`}
    >
      {children}
    </section>
  );
}

function Compare() {
  const t = useTranslations("site.home.compare");
  return (
    <div className="mt-10 md:mt-16">
      <div
        aria-hidden="true"
        className="grid grid-cols-2 gap-x-5 pb-4 font-display text-[17px] font-bold md:grid-cols-3 md:text-[22px]"
      >
        <span className="hidden md:block" />
        <span className="text-text-tertiary">{t("colPagers")}</span>
        <span>{t("colUs")}</span>
      </div>
      <dl className="m-0">
        {ROWS.map((row) => (
          <div
            key={row}
            className="grid grid-cols-2 gap-x-5 gap-y-2 border-t border-solid border-border py-5 md:grid-cols-3 md:py-7"
          >
            <dt className="col-span-2 text-[15px] font-semibold text-text-secondary md:col-span-1 md:text-[19px]">
              {t(`rows.${row}.label`)}
            </dt>
            <dd className="m-0 flex items-start gap-2 text-[17px] text-text-secondary md:text-[21px]">
              <Mark ok={false} />
              {t(`rows.${row}.pagers`)}
            </dd>
            <dd className="m-0 flex items-start gap-2 text-[17px] font-semibold md:text-[21px]">
              <Mark ok />
              {t(`rows.${row}.us`)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Questions() {
  const t = useTranslations("site.home.faq");
  return (
    <div className="mt-8 md:mt-0">
      {FAQ.map((item) => (
        <details key={item} className="group border-b border-solid border-border">
          <summary className="flex min-h-[76px] cursor-pointer list-none items-center justify-between gap-4 py-3 font-display text-[20px] leading-snug font-bold md:text-[24px] [&::-webkit-details-marker]:hidden">
            {t(`${item}.q`)}
            <span
              aria-hidden="true"
              className="text-3xl font-medium text-text-secondary transition-transform duration-150 ease-out group-open:rotate-45"
            >
              +
            </span>
          </summary>
          <p className="m-0 mb-7 max-w-[36em] text-[17px] leading-relaxed text-text-secondary md:text-[19px]">
            {t(`${item}.a`)}
          </p>
        </details>
      ))}
    </div>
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
      className={`mt-[4px] flex-none ${ok ? "" : "text-coral"}`}
    >
      {ok ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : <path d="M7 7l10 10M17 7L7 17" />}
    </svg>
  );
}
