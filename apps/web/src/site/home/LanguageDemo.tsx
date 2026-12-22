"use client";

// "Their phone, their language": tap a language and the real READY screen changes. It never
// changes the website's own language (the globe in the header does that).
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { NATIVE_NAMES } from "@/i18n/locales";
import { PhoneShot, shotLocale, StatusO, type ShotLocale } from "./screens";

const LANGUAGES: readonly ShotLocale[] = ["lt", "fr", "en"];
const READY = ["ready"] as const;

export function LanguageDemo({ title }: { title: string }) {
  const t = useTranslations("site.home");
  const [language, setLanguage] = useState<ShotLocale>(shotLocale(useLocale()));
  return (
    <div className="grid items-center gap-10 md:grid-cols-2 md:gap-16">
      <div>
        <h2
          id="language-title"
          className="m-0 font-display text-[40px] leading-[1.02] font-bold tracking-[-0.03em] text-balance md:text-[64px]"
        >
          {title}
        </h2>
        <p className="mt-4 mb-0 max-w-[26em] text-[18px] text-text-secondary md:text-[21px]">
          {t("language.body")}
        </p>
        <div role="group" aria-label={title} className="mt-7 flex flex-wrap gap-2.5">
          {LANGUAGES.map((l) => (
            <button
              key={l}
              type="button"
              lang={l}
              aria-pressed={l === language}
              onClick={() => setLanguage(l)}
              className={`min-h-[52px] cursor-pointer rounded-pill border-[1.5px] px-4 text-[16px] sm:px-5 sm:text-[17px] font-semibold transition-transform duration-150 ease-out active:scale-[0.97] ${l === language ? "border-pearl bg-pearl text-ink" : "border-control-border bg-transparent text-pearl hover:border-pearl"}`}
            >
              {NATIVE_NAMES[l]}
            </button>
          ))}
        </div>
      </div>
      <div className="relative flex items-center justify-center py-6">
        <StatusO screen="ready" className="w-[min(90vw,480px)]" />
        <div key={language} className="site-bounce" lang={language}>
          <PhoneShot
            locale={language}
            screens={READY}
            active="ready"
            alt={t(`surfaces.samples.${language}`)}
            className="w-[min(72vw,330px)]"
          />
        </div>
      </div>
    </div>
  );
}
