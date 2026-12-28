// ordorago.com home page, for restaurant owners. A stack of full-width sheets, Ink and Pearl by
// turns: the first screen stays put and each rounded sheet slides over what came before.
// Told with photographs of the real product (home/screens.tsx), one idea per sheet: a short
// film, one order pinned while the page scrolls, the staff tablet, setting up, a demo to press,
// languages, buzzers compared, privacy, the offers, questions and the demo request.
// No invented numbers or customer logos (CLAUDE.md rule 10). Lime only on READY and on the
// offers (rule 8).
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { draw } from "@/owner/look";
import { Dish } from "@/owner/Shop";
import { BookForm } from "./home/BookForm";
import { Compare } from "./home/Compare";
import { Dashboard } from "./home/Dashboard";
import { DemoSimulator } from "./home/DemoSimulator";
import { HeroFilm } from "./home/HeroFilm";
import { Journey } from "./home/Journey";
import { LanguageDemo } from "./home/LanguageDemo";
import { Pricing, type Example } from "./home/Pricing";
import { Problems } from "./home/Problems";
import { PrivacyShowcase } from "./home/PrivacyShowcase";
import { Parallax, Reveal, ScrollMarquee } from "./home/Scroll";
import { SetupSteps } from "./home/SetupSteps";
import { StickyCta } from "./home/StickyCta";
import { languageNames, useSiteLinks } from "./links";
import { SiteFrame } from "./SiteFrame";

export const HOME_FAQ = ["after", "app", "noPhone", "locked", "pos", "languages"] as const;

const EXAMPLES: Example[] = (["kebab", "cafe", "sushi"] as const).map((id) => {
  const { card, ink, plate, sign, art } = draw({ foodKind: id, also: [], dish: null, tint: null });
  return { id, colours: { card, ink, plate, sign }, dish: <Dish art={art} moving /> };
});

const h2Class =
  "m-0 font-display text-[40px] leading-[1.02] font-bold tracking-[-0.03em] text-balance md:text-[64px]";
const inner = "mx-auto w-full max-w-[1180px] px-5 md:px-6";

export function HomePage() {
  const t = useTranslations("site.home");
  const links = useSiteLinks();
  return (
    <SiteFrame page="home" cta={{ href: links.start, label: t("ctaStart") }}>
      {/* The first screen stays behind while the first sheet slides over it */}
      <section
        aria-labelledby="hero-title"
        className="site-hero overflow-hidden pb-14 md:pb-[72px] lg:h-[max(100svh,640px)] lg:pb-0"
      >
        <div className="mx-auto flex w-full max-w-[1180px] flex-col items-center gap-2.5 pt-16 lg:grid lg:h-full lg:grid-cols-[1fr_auto] lg:content-center lg:gap-x-14 lg:gap-y-9 lg:px-6 lg:pb-14">
          {/* The film says it in pictures and big titles: on a phone these words are for screen
              readers and search engines only, so the film gets the whole width */}
          <div className="max-lg:sr-only lg:self-end">
            <a
              href="#pricing"
              className="inline-flex min-h-11 items-center gap-2.5 rounded-pill bg-surface px-4 text-[13px] font-semibold whitespace-nowrap text-pearl sm:text-[15px]"
            >
              <span
                aria-hidden="true"
                className="site-offer-fill size-2.5 flex-none rounded-full"
              />
              {t("offerBadge")}
            </a>
            <h1
              id="hero-title"
              className="mt-3 mb-0 font-display text-[clamp(38px,11vw,54px)] leading-[0.98] font-bold tracking-[-0.035em] whitespace-pre-line lg:mt-4 lg:text-[clamp(52px,5.4vw,74px)]"
            >
              {t("title")}
            </h1>
            <p className="mt-4 mb-0 hidden max-w-[25em] text-[17px] leading-snug text-text-secondary lg:mt-7 lg:block lg:text-[21px]">
              {t("lede")}
            </p>
          </div>
          {/* A phone's width decides, never its height: Chrome on an iPhone reports a height far too
              small when the page opens with the keyboard up. Tablets and computers fill the height */}
          <Parallax
            speed={0.12}
            className="flex w-full flex-none justify-center lg:row-span-2 lg:w-auto"
          >
            <HeroFilm className="w-full sm:max-lg:max-w-[max(520px,calc((100svh-200px)*0.8))] lg:h-[clamp(460px,100svh-160px,860px)] lg:w-auto lg:max-w-none" />
          </Parallax>
          <div
            id="hero-cta"
            className="relative flex flex-none flex-wrap items-center justify-center gap-x-6 gap-y-2 lg:justify-start lg:self-start lg:pb-0"
          >
            <a
              href={links.start}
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
      </section>

      {/* One order: the phone stays, its screens change */}
      <Sheet light id="how">
        <Journey title={t("journey.title")} />
        <p className="m-0 pb-20 text-center text-sm text-text-tertiary">{t("shotsNote")}</p>
      </Sheet>

      {/* Why it matters: today's counter next to the same one with ORDORAGO */}
      <Sheet light id="why">
        <div className={`${inner} pt-16 pb-24 md:pt-28 md:pb-36`}>
          <h2 id="why-title" className={h2Class}>
            {t("problems.title")}
          </h2>
          <Problems />
        </div>
      </Sheet>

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

      {/* Buzzers against the customer's own phone */}
      <Sheet light id="compare">
        <div className={`${inner} pt-20 pb-16 md:pt-36 md:pb-24`}>
          <h2 id="compare-title" className={`${h2Class} max-w-[13em]`}>
            {t("compare.title")}
          </h2>
          <Compare />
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

      <Sheet light id="pricing">
        <Pricing examples={EXAMPLES} />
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
        <div className={`${inner} grid items-start gap-10 pt-20 md:pt-36 lg:grid-cols-2 lg:gap-20`}>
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
                  <Tick />
                  {t(`book.${p}`)}
                </li>
              ))}
            </ul>
          </div>
          <BookForm />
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

function Questions() {
  const t = useTranslations("site.home.faq");
  return (
    <div className="mt-8 md:mt-0">
      {HOME_FAQ.map((item) => (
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
            {t(`${item}.a`, { languages: languageNames() })}
          </p>
        </details>
      ))}
    </div>
  );
}

function Tick() {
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
      className="mt-[4px] flex-none"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}
