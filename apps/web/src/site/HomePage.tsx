// ordorago.com home page, for restaurant owners. Show, don't tell: the hero phone plays the
// customer's journey, the demo lets the visitor run the counter, and every section leads with
// the real screens (lock screen, Dynamic Island, browser, counter TV, staff tablet). No prices
// yet, no invented numbers or customer logos (CLAUDE.md rule 10). Lime only on READY (rule 8).
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { BookForm } from "./home/BookForm";
import { DemoSimulator } from "./home/DemoSimulator";
import {
  ComingPicture,
  CounterScreen,
  IslandOpen,
  IslandPill,
  NUMBER,
  OrderCard,
} from "./home/Devices";
import { HeroPhone } from "./home/HeroPhone";
import { StickyCta } from "./home/StickyCta";
import { SiteFrame } from "./SiteFrame";

const USES = ["takeaway", "foodCourts", "coffee", "bakeries", "streetFood", "events"] as const;
const SURFACES = ["lock", "island", "browser", "counter", "language", "coming"] as const;
const ROWS = ["buy", "range", "lost", "clean", "language", "coming"] as const;
const STAFF = ["ready", "undo", "recall", "offline", "counter", "setup"] as const;
const PRIVACY = ["names", "deleted", "eu"] as const;
const FAQ = ["app", "noPhone", "locked", "pos", "languages"] as const;

const primary =
  "inline-flex min-h-[54px] items-center justify-center rounded-pill bg-pearl px-7 text-[17px] font-semibold text-ink transition-transform duration-150 ease-out active:scale-[0.97]";
const ghost =
  "inline-flex min-h-[54px] items-center justify-center rounded-pill border-[1.5px] border-control-border px-7 text-[17px] font-semibold text-pearl hover:border-text-tertiary";
const kickerClass = "m-0 mb-3 text-sm font-bold tracking-[0.06em] text-text-secondary uppercase";
const h2Class =
  "m-0 max-w-[780px] font-display text-[30px] leading-[1.05] font-bold tracking-[-0.02em] sm:text-[46px]";

export function HomePage() {
  const t = useTranslations("site.home");
  const td = useTranslations("site.home.demo");
  return (
    <SiteFrame wide cta={{ href: "#book", label: t("ctaPrimary") }}>
      {/* Hero: the promise, and a phone that shows it */}
      <div className="grid items-center gap-10 lg:grid-cols-[1.1fr_0.9fr] lg:gap-12">
        <div className="text-center lg:text-start">
          <p className="m-0 inline-flex items-center gap-2 rounded-pill border border-border px-3.5 py-1.5 text-sm font-semibold text-text-secondary">
            <span aria-hidden="true" className="size-2 rounded-full bg-pearl" />
            {t("eyebrow")}
          </p>
          <h1 className="mt-5 mb-0 font-display text-[40px] leading-[1] font-bold tracking-[-0.03em] [overflow-wrap:anywhere] sm:text-[64px]">
            {t("title")}
            <span className="block text-text-secondary">{t("titleLine2")}</span>
          </h1>
          <p className="mx-auto mt-5 mb-0 max-w-[32em] text-[18px] leading-relaxed text-text-on-ink-card lg:mx-0">
            {t("lede")}
          </p>
          <div
            id="hero-cta"
            className="mt-7 flex flex-col gap-3 sm:flex-row sm:justify-center lg:justify-start"
          >
            <a href="#book" className={primary}>
              {t("ctaPrimary")}
            </a>
            <a href="#demo" className={ghost}>
              {t("ctaDemo")}
            </a>
          </div>
          <p className="mt-4 mb-0 text-sm text-text-secondary">{t("heroNote")}</p>
        </div>
        <section aria-label={t("hero.stepsLabel")}>
          <HeroPhone />
        </section>
      </div>

      <ul
        aria-label={t("uses.label")}
        className="m-0 -mx-6 mt-14 flex list-none gap-2.5 overflow-x-auto px-6 pb-2 sm:mx-0 sm:flex-wrap sm:justify-center sm:px-0 lg:justify-start"
      >
        {USES.map((use) => (
          <li
            key={use}
            className="flex-none rounded-pill border border-border bg-surface px-4 py-2.5 text-[15px] font-semibold"
          >
            {t(`uses.${use}`)}
          </li>
        ))}
      </ul>

      {/* The live demo */}
      <Section id="demo" kicker={t("demo.kicker")} title={t("demo.title")}>
        <div className="mt-8">
          <DemoSimulator />
        </div>
      </Section>

      {/* Every surface the product really uses */}
      <Section id="screens" kicker={t("surfaces.kicker")} title={t("surfaces.title")}>
        <ul className="m-0 mt-10 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {SURFACES.map((s) => (
            <li key={s} className="overflow-hidden rounded-[28px] border border-border bg-surface">
              <div
                aria-hidden="true"
                className="flex h-[220px] items-center justify-center bg-ink/60 p-5"
              >
                <SurfaceVisual surface={s} />
              </div>
              <div className="p-5">
                <h3 className="m-0 font-display text-[20px] font-bold">
                  {t(`surfaces.${s}.title`)}
                </h3>
                <p className="mt-1 mb-0 text-[15px] text-text-secondary">
                  {t(`surfaces.${s}.body`)}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </Section>

      {/* Buzzer pagers against the customer's own phone */}
      <Section id="compare" kicker={t("compare.kicker")} title={t("compare.title")}>
        <div className="mt-10 overflow-hidden rounded-[28px] border border-border">
          <div className="grid grid-cols-2">
            <div className="flex flex-col items-center gap-3 bg-surface px-3 py-6 text-center sm:flex-row sm:justify-center">
              <PagerIcon />
              <span className="font-display text-[17px] font-bold text-text-secondary">
                {t("compare.colPagers")}
              </span>
            </div>
            <div className="flex flex-col items-center gap-3 bg-pearl px-3 py-6 text-center text-ink sm:flex-row sm:justify-center">
              <PhoneIcon />
              <span className="font-display text-[17px] font-bold">{t("compare.colUs")}</span>
            </div>
          </div>
          <dl className="m-0">
            {ROWS.map((row) => (
              <div key={row} className="border-t border-border">
                <dt className="px-4 pt-3 text-center text-[12px] font-bold tracking-[0.06em] text-text-tertiary uppercase">
                  {t(`compare.rows.${row}.label`)}
                </dt>
                <dd className="m-0 grid grid-cols-2 text-[15px] sm:text-[17px]">
                  <span className="flex items-center justify-center gap-2 px-3 pt-1 pb-3.5 text-center text-text-secondary">
                    <Mark ok={false} />
                    {t(`compare.rows.${row}.pagers`)}
                  </span>
                  <span className="flex items-center justify-center gap-2 px-3 pt-1 pb-3.5 text-center font-semibold">
                    <Mark ok />
                    {t(`compare.rows.${row}.us`)}
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </Section>

      {/* For the staff: the tablet, and what it does */}
      <Section id="staff" kicker={t("staff.kicker")} title={t("staff.title")}>
        <div className="mt-10 grid items-center gap-10 lg:grid-cols-[1fr_1fr]">
          <div
            aria-hidden="true"
            className="rounded-[30px] border-[10px] border-[#07080b] bg-ink p-3 shadow-[0_0_0_1.5px_#3a3e50,0_40px_80px_-30px_rgb(0_0_0/0.9)] sm:p-4"
          >
            <div className="mb-3 flex items-center justify-between text-sm text-text-secondary">
              <span className="font-display text-lg font-bold text-pearl">{td("orders")}</span>
              <span>{td("preparingCount", { count: 4 })}</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[
                ["031", "ready"],
                [NUMBER, "coming"],
                ["036", "prep"],
                ["037", "prep"],
                ["038", "prep"],
                ["039", "prep"],
              ].map(([n, s]) => (
                <div
                  key={n}
                  className="flex flex-col gap-2 rounded-[16px] border border-border bg-surface p-2.5 sm:p-3"
                >
                  <span className="font-display text-[24px] leading-none font-bold sm:text-[32px]">
                    {n}
                  </span>
                  <span className="flex items-center gap-1.5 text-[11px] text-text-secondary">
                    <span
                      className={`size-2 flex-none rounded-full ${s === "prep" ? "bg-amber" : "bg-pearl"}`}
                    />
                    {s === "prep" ? td("statusPreparing") : td("statusReady")}
                  </span>
                  {s === "coming" ? (
                    <span className="self-start rounded-pill bg-pearl px-2 py-0.5 text-[11px] font-semibold text-ink">
                      {td("onTheWay")}
                    </span>
                  ) : null}
                  <span
                    className={`mt-auto grid min-h-9 place-items-center rounded-pill text-[11px] font-semibold sm:text-[12px] ${s === "prep" ? "bg-pearl text-ink" : "border border-control-border"}`}
                  >
                    {s === "prep" ? td("ready") : td("collected")}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <ul className="m-0 grid list-none gap-6 p-0 sm:grid-cols-2">
            {STAFF.map((item) => (
              <li key={item} className="flex gap-3.5">
                <span className="grid size-11 flex-none place-items-center rounded-[14px] bg-surface text-pearl">
                  <FeatureIcon name={item} />
                </span>
                <span>
                  <b className="block font-display text-[17px]">{t(`staff.${item}.title`)}</b>
                  <span className="text-[15px] text-text-secondary">{t(`staff.${item}.body`)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </Section>

      <Section id="privacy" kicker={t("privacy.kicker")} title={t("privacy.title")}>
        <ul className="m-0 mt-8 grid list-none gap-4 p-0 md:grid-cols-3">
          {PRIVACY.map((item) => (
            <li key={item} className="rounded-[24px] border border-border bg-surface p-6">
              <span className="mb-4 grid size-12 place-items-center rounded-full bg-ink text-pearl">
                <FeatureIcon name={item} />
              </span>
              <b className="block font-display text-[19px]">{t(`privacy.${item}.title`)}</b>
              <span className="text-[15px] text-text-secondary">{t(`privacy.${item}.body`)}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="faq" kicker={t("faq.kicker")} title={t("faq.title")}>
        <div className="mt-6 max-w-[820px]">
          {FAQ.map((item, i) => (
            <details key={item} open={i === 0} className="group border-b border-divider">
              <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 font-display text-[18px] font-bold [&::-webkit-details-marker]:hidden">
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
        className="mt-20 grid scroll-mt-24 items-start gap-10 rounded-[32px] border border-border bg-surface p-6 sm:mt-28 sm:p-12 lg:grid-cols-2"
      >
        <div>
          <p className={kickerClass}>{t("book.kicker")}</p>
          <h2 id="book-title" className={h2Class}>
            {t("book.title")}
          </h2>
          <p className="mt-4 mb-0 text-lg text-text-on-ink-card">{t("book.sub")}</p>
          <ul className="mt-6 mb-0 flex list-none flex-col gap-3 p-0 text-text-secondary">
            {(["pointReply", "pointCommit", "pointPilot"] as const).map((p) => (
              <li key={p} className="flex items-start gap-2.5">
                <Mark ok />
                {t(`book.${p}`)}
              </li>
            ))}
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
  children,
}: {
  id: string;
  kicker: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="mt-20 scroll-mt-24 sm:mt-28">
      <p className={kickerClass}>{kicker}</p>
      <h2 id={`${id}-title`} className={h2Class}>
        {title}
      </h2>
      {children}
    </section>
  );
}

function SurfaceVisual({ surface }: { surface: (typeof SURFACES)[number] }) {
  const t = useTranslations("site.home");
  const td = useTranslations("site.home.demo");
  switch (surface) {
    case "lock":
      return (
        <div className="site-wallpaper w-full max-w-[280px] rounded-[26px] p-3">
          <OrderCard state="ready" action={<ComingPicture label={td("coming")} />} />
        </div>
      );
    case "island":
      return (
        <div className="flex w-full max-w-[290px] flex-col items-center gap-3">
          <IslandPill waiting="4:12" />
          <IslandOpen state="ready" action={<ComingPicture label={td("coming")} onInk />} />
        </div>
      );
    case "browser":
      return (
        <div className="w-full max-w-[220px] overflow-hidden rounded-[18px] border border-border bg-[#07080b]">
          <div className="px-3 py-2 text-center text-[11px] text-text-secondary">
            ordorago.com/r/…
          </div>
          <div className="site-ready-screen flex flex-col items-center gap-0.5 px-3 py-4 text-center">
            <b className="font-display text-[14px]">{td("readyTitle")}</b>
            <span className="font-display text-[44px] leading-none font-bold">{NUMBER}</span>
            <span className="text-[11px] font-semibold">{td("where2")}</span>
          </div>
        </div>
      );
    case "counter":
      return (
        <div className="w-full max-w-[300px]">
          <CounterScreen preparing={["036", "037", "039"]} ready={["031", NUMBER]} />
        </div>
      );
    case "language":
      return (
        <div className="flex w-full max-w-[280px] flex-col gap-2">
          {(["en", "fr", "lt"] as const).map((l, n) => (
            <span
              key={l}
              lang={l}
              className={`flex items-center gap-2.5 rounded-2xl bg-surface px-3 py-2.5 text-[14px] font-semibold ${n === 1 ? "ms-6" : n === 2 ? "ms-12" : ""}`}
            >
              <span className="rounded-md bg-pearl px-1.5 py-0.5 text-[11px] font-bold text-ink uppercase">
                {l}
              </span>
              {t(`surfaces.samples.${l}`)}
            </span>
          ))}
        </div>
      );
    case "coming":
      return (
        <div className="flex w-full max-w-[200px] flex-col gap-2.5 rounded-[20px] border border-border bg-surface p-4">
          <span className="font-display text-[44px] leading-none font-bold">{NUMBER}</span>
          <span className="flex items-center gap-2 text-sm text-text-secondary">
            <span className="size-2.5 rounded-full bg-pearl" />
            {td("statusReady")}
          </span>
          <span className="self-start rounded-pill bg-pearl px-3 py-1 text-sm font-semibold text-ink">
            {td("onTheWay")}
          </span>
        </div>
      );
  }
}

function Mark({ ok }: { ok: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`mt-0.5 flex-none ${ok ? "" : "text-coral"}`}
    >
      {ok ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : <path d="M7 7l10 10M17 7L7 17" />}
    </svg>
  );
}

function PagerIcon() {
  return (
    <svg width="44" height="44" viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <rect
        x="6"
        y="8"
        width="36"
        height="32"
        rx="12"
        fill="#2b2f40"
        stroke="#4a4e60"
        strokeWidth="2"
      />
      <circle cx="24" cy="24" r="7" fill="#14161F" stroke="#4a4e60" strokeWidth="2" />
      <circle cx="14" cy="15" r="2" fill="#F2B64D" />
    </svg>
  );
}

function PhoneIcon() {
  return (
    <svg width="44" height="44" viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <rect x="13" y="4" width="22" height="40" rx="6" fill="#14161F" />
      <rect x="20" y="7" width="8" height="3" rx="1.5" fill="#F6F4EE" />
      <rect x="16" y="20" width="16" height="10" rx="3" fill="#F6F4EE" />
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
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}
