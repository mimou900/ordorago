"use client";

// Compact language button: a globe plus the current code, with the native select laid over
// it. Labelled icons are recognised far more reliably than bare ones, and the phone's own
// picker scales to every language we add (docs/design/owner-onboarding.html, frame 1).
import type { Locale } from "@ordorago/shared/locales";
import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { setLocale } from "@/i18n/actions";
import { NATIVE_NAMES } from "@/i18n/locales";

/** `tall`: the 64 px staff size (CLAUDE.md rule 6); otherwise 44 px. */
export function LanguagePicker({ locales, tall }: { locales: readonly Locale[]; tall?: boolean }) {
  const t = useTranslations("common");
  const current = useLocale() as Locale;
  const [pending, startTransition] = useTransition();

  return (
    <label
      className={`relative inline-flex ${tall ? "h-16" : "h-11"} items-center gap-1.5 rounded-pill border-[1.5px] border-control-border ps-2.5 pe-3 text-[13px] font-semibold leading-none tracking-[0.04em] text-pearl hover:border-text-tertiary has-[select:focus-visible]:outline-3 has-[select:focus-visible]:outline-offset-3 has-[select:focus-visible]:outline-pearl`}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
      </svg>
      <span aria-hidden="true">{current.toUpperCase()}</span>
      <select
        aria-label={t("languageLabel", { language: NATIVE_NAMES[current] })}
        value={current}
        disabled={pending}
        onChange={(event) => {
          const next = event.target.value;
          startTransition(async () => {
            await setLocale(next);
            // A full reload: html lang and dir must change too (Arabic is RTL),
            // and a soft refresh after the server action was seen to be dropped
            window.location.reload();
          });
        }}
        className="absolute -inset-[1.5px] cursor-pointer opacity-0 text-base"
      >
        {locales.map((locale) => (
          <option key={locale} value={locale} lang={locale}>
            {NATIVE_NAMES[locale]}
          </option>
        ))}
      </select>
    </label>
  );
}
