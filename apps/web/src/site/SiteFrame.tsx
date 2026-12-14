// The public website's frame (ordorago.com): home, help and the legal pages share one
// header and footer. Pearl on Ink like the rest of the product; lime appears only in the
// READY example on the home page (CLAUDE.md rule 8).
import { useTranslations } from "next-intl";
import Link from "next/link";
import type { ReactNode } from "react";
import { LanguagePicker } from "@/components/LanguagePicker";
import { Wordmark } from "@/components/Wordmark";
import { enabledLocales } from "@/i18n/locales";

export const linkClass =
  "font-semibold text-pearl underline decoration-control-border decoration-[1.5px] underline-offset-[5px] hover:decoration-pearl";

export function SiteFrame({
  children,
  wide,
  cta,
}: {
  children: ReactNode;
  wide?: boolean;
  /** The page's main ask, repeated in the header (the home page's "Book a demo"). */
  cta?: { href: string; label: string };
}) {
  const t = useTranslations("site.nav");
  const tc = useTranslations("common");
  const width = wide ? "max-w-[1180px]" : "max-w-[720px]";
  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip">
      <header className="border-b border-divider">
        <div
          className={`mx-auto flex w-full ${width} items-center justify-between gap-x-4 gap-y-3 px-5 py-3 sm:flex-wrap sm:px-6 sm:py-4`}
        >
          <Link href="/" className="inline-flex min-h-11 items-center rounded-sm">
            <Wordmark label={tc("logo")} />
          </Link>
          <nav
            aria-label={t("headerLabel")}
            className="flex items-center gap-2 sm:flex-wrap sm:gap-3"
          >
            <Link
              href="/support"
              className="hidden min-h-11 items-center px-2 sm:inline-flex text-[15px] font-semibold text-pearl hover:underline"
            >
              {t("support")}
            </Link>
            <Link
              href="/owner"
              className={`${cta ? "hidden sm:inline-flex" : "inline-flex"} min-h-11 items-center rounded-pill border-[1.5px] border-control-border px-4 text-[15px] font-semibold text-pearl hover:border-text-tertiary`}
            >
              {t("signIn")}
            </Link>
            <LanguagePicker locales={enabledLocales()} />
            {cta ? (
              <a
                href={cta.href}
                className="inline-flex min-h-11 items-center rounded-pill bg-pearl px-4 text-[14px] font-semibold whitespace-nowrap text-ink sm:text-[15px]"
              >
                {cta.label}
              </a>
            ) : null}
          </nav>
        </div>
      </header>
      <main id="main" className={`mx-auto w-full ${width} flex-1 px-6 pt-8 pb-20 sm:pt-12`}>
        {children}
      </main>
      <footer className="border-t border-divider">
        <div
          className={`mx-auto flex w-full ${width} flex-col gap-4 px-6 py-8 sm:flex-row sm:items-center sm:justify-between`}
        >
          <nav aria-label={t("footerLabel")}>
            <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0">
              {(["support", "privacy", "terms", "legal"] as const).map((page) => (
                <li key={page}>
                  <Link
                    href={`/${page}`}
                    className="inline-flex min-h-11 items-center text-[15px] text-text-secondary hover:text-pearl hover:underline"
                  >
                    {t(page)}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <p className="m-0 text-sm text-text-tertiary">
            {t("copyright", { year: new Date().getFullYear() })}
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
