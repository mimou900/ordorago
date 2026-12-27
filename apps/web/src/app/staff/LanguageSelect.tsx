"use client";

// The language as a plain select: the device's own list, which stays easy with many languages
// (docs/design/staff-rush.html, decision 85).
import type { Locale } from "@ordorago/shared/locales";
import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { setLocale } from "@/i18n/actions";
import { NATIVE_NAMES } from "@/i18n/locales";

export function LanguageSelect({ locales }: { locales: readonly Locale[] }) {
  const t = useTranslations("staff.header");
  const current = useLocale();
  const [pending, start] = useTransition();
  if (locales.length < 2) return null;
  return (
    <select
      className="staff-select"
      aria-label={t("language")}
      value={current}
      disabled={pending}
      onChange={(event) => {
        const next = event.target.value as Locale;
        start(async () => {
          await setLocale(next);
          // The page's own language and direction change too (Arabic)
          window.location.reload();
        });
      }}
    >
      {locales.map((locale) => (
        <option key={locale} value={locale} lang={locale}>
          {NATIVE_NAMES[locale]}
        </option>
      ))}
    </select>
  );
}
