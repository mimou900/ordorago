// The public website's frame (ordorago.com): home, help and the legal pages share one
// header and footer. Pearl on Ink like the rest of the product; lime appears only in the
// READY example on the home page (CLAUDE.md rule 8).
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import type { ReactNode } from "react";
import { LanguagePicker } from "@/components/LanguagePicker";
import { Wordmark } from "@/components/Wordmark";
import { enabledLocales, NATIVE_NAMES } from "@/i18n/locales";
import { HeaderMenu } from "./HeaderMenu";
import { Closing } from "./home/Closing";
import { useSiteLinks } from "./links";
import { localePath, SITE_PAGES, type SitePage } from "./paths";
import { OPERATOR } from "./operator";
import { ThemeToggle } from "./ThemeToggle";

/** The copyright year the site launches with; later years follow by themselves. */
const FIRST_YEAR = 2027;

export const linkClass =
  "font-semibold text-pearl underline decoration-control-border decoration-[1.5px] underline-offset-[5px] hover:decoration-pearl";

export function SiteFrame({
  children,
  page,
  path = SITE_PAGES[page],
  cta,
}: {
  children: ReactNode;
  /** The page's own address without its language, when it is one of several (a country, a city). */
  path?: string;
  /** Which page this is. Home has full-width sheets under a header that stays, in a fixed palette. */
  page: SitePage;
  /** The page's main ask, repeated in the header (the home page's "Book a demo"). */
  cta?: { href: string; label: string };
}) {
  const t = useTranslations("site.nav");
  const tc = useTranslations("common");
  const links = useSiteLinks();
  const locale = useLocale();
  const home = page === "home";
  const sections = [
    [links.section("how"), t("footerHow")],
    [links.section("staff"), t("footerStaff")],
    [links.section("pricing"), t("footerPricing")],
    [links.section("faq"), t("footerFaq")],
  ] as const;
  const width = home ? "max-w-[1180px]" : "max-w-[720px]";
  return (
    <div
      data-theme={home ? "dark" : undefined}
      className="site-theme flex min-h-dvh flex-col overflow-x-clip bg-ink text-pearl"
    >
      <header className={home ? "fixed inset-x-0 top-0 z-40 bg-ink" : ""}>
        <div
          className={`mx-auto flex w-full ${width} items-center justify-between gap-x-4 gap-y-3 px-5 sm:px-6 ${home ? "h-16" : "py-3 sm:flex-wrap sm:py-4"}`}
        >
          <Link href={links.page("home")} className="inline-flex min-h-11 items-center rounded-sm">
            <Wordmark label={tc("logo")} />
          </Link>
          <nav
            aria-label={t("headerLabel")}
            className={`flex items-center gap-2 sm:gap-3 ${home ? "" : "sm:flex-wrap"}`}
          >
            {home
              ? sections.map(([href, text]) => (
                  <a
                    key={href}
                    href={href}
                    className="hidden min-h-11 items-center px-2 text-[15px] font-semibold whitespace-nowrap text-pearl hover:underline xl:inline-flex"
                  >
                    {text}
                  </a>
                ))
              : null}
            <Link
              href={links.page("support")}
              className={`hidden min-h-11 items-center px-2 text-[15px] font-semibold text-pearl hover:underline ${home ? "" : "sm:inline-flex"}`}
            >
              {t("support")}
            </Link>
            <a
              href={links.owner}
              className="hidden min-h-11 items-center px-2 text-[15px] font-semibold whitespace-nowrap text-pearl hover:underline sm:inline-flex"
            >
              {t("signIn")}
            </a>
            {home ? null : <ThemeToggle toLight={t("themeLight")} toDark={t("themeDark")} />}
            <LanguagePicker locales={enabledLocales()} />
            {cta ? (
              <a
                href={cta.href}
                className="hidden min-h-11 items-center rounded-pill bg-pearl px-4 text-[15px] font-semibold whitespace-nowrap text-ink sm:inline-flex"
              >
                {cta.label}
              </a>
            ) : null}
            {home ? (
              <HeaderMenu
                label={t("menu")}
                links={[
                  ...sections,
                  [links.page("support"), t("support")],
                  [links.owner, t("signIn")],
                ]}
              />
            ) : null}
          </nav>
        </div>
      </header>
      <main
        id="main"
        className={
          home ? "w-full flex-1" : `mx-auto w-full ${width} flex-1 px-6 pt-10 pb-20 sm:pt-16`
        }
      >
        {children}
      </main>
      <footer className="relative overflow-hidden bg-ink pt-32 sm:pt-44">
        <div className="mx-auto w-full max-w-[1180px] px-6">
          {/* The last ask: a scene of its own at the end of the home page, two lines elsewhere */}
          {home ? (
            <Closing />
          ) : (
            <div className="flex flex-col items-start gap-8 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <p className="m-0 max-w-[11em] font-display text-[40px] leading-[0.98] font-bold tracking-[-0.035em] sm:text-[68px]">
                  {t("footerTitle")}
                </p>
                <p className="mt-5 mb-0 max-w-[30em] text-[17px] text-text-secondary sm:text-[19px]">
                  {t("footerLede")}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-7 gap-y-4">
                <a
                  href={links.start}
                  className="inline-flex min-h-[56px] items-center justify-center rounded-pill bg-pearl px-8 text-[17px] font-semibold text-ink transition-transform duration-150 ease-out active:scale-[0.97]"
                >
                  {t("footerStart")}
                </a>
                <a
                  href={links.section("book")}
                  className={`${linkClass} inline-flex min-h-11 items-center text-[17px]`}
                >
                  {t("footerDemo")}
                </a>
              </div>
            </div>
          )}

          <nav
            aria-label={t("footerLabel")}
            className="mt-24 grid grid-cols-2 gap-x-6 gap-y-10 text-[15px] sm:grid-cols-4"
          >
            <FooterList
              id="footer-product"
              title={t("footerProduct")}
              links={[
                [links.section("how"), t("footerHow")],
                [links.section("demo"), t("footerLive")],
                [links.section("pricing"), t("footerPricing")],
                [links.page("pager"), t("pager")],
                [links.section("faq"), t("footerFaq")],
              ]}
            />
            <FooterList
              id="footer-company"
              title={t("footerCompany")}
              links={[
                // On a phone the header has no room for it, so owners find it here
                [links.owner, t("signIn")],
                ...(["restaurants", "support", "privacy", "terms", "legal"] as const).map(
                  (name): [string, string] => [links.page(name), t(name)],
                ),
              ]}
            />
            <div className="col-span-2 flex flex-col gap-3">
              <p className="m-0 font-semibold text-text-tertiary">{t("footerContact")}</p>
              <a
                href={`mailto:${OPERATOR.email}`}
                className="inline-flex min-h-11 items-center self-start font-display text-[22px] font-bold hover:underline sm:text-[28px]"
              >
                {OPERATOR.email}
              </a>
              <p className="m-0 text-text-secondary">{t("footerHosted")}</p>
              {/* Plain links, so a search engine finds this page in every language */}
              <ul className="m-0 flex list-none flex-wrap gap-x-5 p-0">
                {enabledLocales().map((l) => (
                  <li key={l}>
                    <a
                      href={localePath(l, path)}
                      hrefLang={l}
                      lang={l}
                      aria-current={l === locale ? "true" : undefined}
                      className="inline-flex min-h-11 items-center text-text-secondary hover:text-pearl hover:underline aria-[current]:font-semibold aria-[current]:text-pearl"
                    >
                      {NATIVE_NAMES[l]}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </nav>
        </div>

        {/* The name, edge to edge, sinking behind the last line: the top 75% of it shows. The
            box is sized in the word's own em, so the cut is the same on every screen. */}
        <div className="mt-16 flex h-[0.94em] items-start pt-[0.25em] justify-center overflow-hidden border-b border-solid border-border px-2 text-[clamp(44px,13.2vw,190px)] select-none sm:mt-24">
          <Wordmark label={tc("logo")} size="giant" />
        </div>

        <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-2 px-6 pt-8 pb-10 text-sm text-text-tertiary sm:flex-row sm:justify-between">
          <p className="m-0">
            {t("copyright", { year: String(Math.max(FIRST_YEAR, new Date().getFullYear())) })}
          </p>
        </div>
      </footer>
    </div>
  );
}

/** Title block of an inner page, with the date the text last changed when it has one. */
export function PageHeading({
  title,
  lede,
  note,
}: {
  title: string;
  lede?: string;
  note?: string;
}) {
  return (
    <div className="mb-10">
      <h1 className="m-0 font-display text-[40px] leading-[1.08] font-bold tracking-[-0.01em] [overflow-wrap:anywhere] sm:text-[48px]">
        {title}
      </h1>
      {lede ? <p className="mt-4 mb-0 text-lg text-text-secondary">{lede}</p> : null}
      {note ? <p className="mt-3 mb-0 text-sm text-text-tertiary">{note}</p> : null}
    </div>
  );
}

function FooterList({
  id,
  title,
  links,
}: {
  id: string;
  title: string;
  links: [href: string, label: string][];
}) {
  return (
    <div className="flex flex-col gap-1">
      <p id={id} className="m-0 mb-2 font-semibold text-text-tertiary">
        {title}
      </p>
      <ul aria-labelledby={id} className="m-0 flex list-none flex-col p-0">
        {links.map(([href, label]) => (
          <li key={href}>
            <a
              href={href}
              className="inline-flex min-h-11 items-center text-text-secondary hover:text-pearl hover:underline"
            >
              {label}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
