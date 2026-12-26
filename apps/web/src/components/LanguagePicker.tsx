"use client";

// Compact language button: a globe plus the current code. It opens a small menu of the
// languages, each written in its own language, with the current one ticked. A labelled icon
// is recognised far more reliably than a bare one (docs/design/owner-onboarding.html, frame 1).
// The menu fades and lifts in (transform and opacity only, CLAUDE.md rule 7); Escape, a tap
// outside or choosing a language closes it and gives focus back to the button.
import type { Locale } from "@ordorago/shared/locales";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { setLocale } from "@/i18n/actions";
import { NATIVE_NAMES } from "@/i18n/locales";
import { localePath, splitLocalePath } from "@/site/paths";

/** More languages than this are not read at a glance: in alphabetical order, with a search. */
const AT_A_GLANCE = 8;
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * `tall`: the 64 px staff size (CLAUDE.md rule 6); otherwise 44 px. `solid`: a filled pill with the
 * language's own name, on the photo screens.
 */
export function LanguagePicker({
  locales,
  tall,
  solid,
  beforeReload,
}: {
  locales: readonly Locale[];
  tall?: boolean;
  solid?: boolean;
  /** The page loads again in the new language: the moment to keep what was typed. */
  beforeReload?: () => void;
}) {
  const t = useTranslations("common");
  const current = useLocale() as Locale;
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const [typed, setTyped] = useState("");
  const long = locales.length > AT_A_GLANCE;
  // Found by its own name, its two letters, or its name in English or in the page's language
  const listed = !long
    ? locales
    : [...locales]
        .sort((a, b) => NATIVE_NAMES[a].localeCompare(NATIVE_NAMES[b]))
        .filter((l) => {
          if (!open || !typed.trim()) return true;
          const names = [current, "en"].map((lang) =>
            new Intl.DisplayNames([lang], { type: "language" }).of(l),
          );
          return [NATIVE_NAMES[l], l, ...names].some((n) =>
            plain(n ?? "").startsWith(plain(typed.trim())),
          );
        });

  useEffect(() => {
    if (!open) return;
    // Focus the current language, so arrow keys and Enter start from it
    root.current?.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus();
    const close = (focusButton: boolean) => {
      setOpen(false);
      if (focusButton) button.current?.focus();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close(true);
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const items = [...(root.current?.querySelectorAll<HTMLButtonElement>("li button") ?? [])];
        const at = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = (at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
        items[next]?.focus();
      }
    };
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close(false);
    };
    const onFocus = (event: FocusEvent) => {
      if (!root.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("focusin", onFocus);
    };
  }, [open]);

  const choose = (next: Locale) => {
    setOpen(false);
    if (next === current) {
      button.current?.focus();
      return;
    }
    startTransition(async () => {
      await setLocale(next);
      beforeReload?.();
      // A full reload: html lang and dir must change too (Arabic is RTL),
      // and a soft refresh after the server action was seen to be dropped
      // On the website the language is in the address (/lt/support): go to the same page there
      const here = splitLocalePath(window.location.pathname, locales);
      if (here) {
        window.location.assign(
          localePath(next, here.path) + window.location.search + window.location.hash,
        );
      } else window.location.reload();
    });
  };

  return (
    <div ref={root} className="relative inline-flex">
      <button
        ref={button}
        type="button"
        aria-label={t("languageLabel", { language: NATIVE_NAMES[current] })}
        aria-expanded={open}
        aria-controls={menuId}
        disabled={pending}
        onClick={() => {
          setTyped("");
          setOpen((o) => !o);
        }}
        className={`inline-flex cursor-pointer items-center rounded-pill leading-none whitespace-nowrap font-semibold ${solid ? "h-12 gap-2.5 border-0 bg-pearl px-4 text-base text-ink" : `${tall ? "h-16" : "h-11"} gap-2 border-[1.5px] border-control-border bg-transparent px-3 text-[13px] tracking-[0.04em] text-pearl transition-colors duration-150 hover:border-text-tertiary aria-expanded:border-pearl`}`}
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
        <span aria-hidden="true">{solid ? NATIVE_NAMES[current] : current.toUpperCase()}</span>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={`flex-none ${solid ? "" : "text-text-tertiary"} transition-transform duration-200 ${open ? "rotate-180" : ""}`}
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      <div
        id={menuId}
        hidden={!open}
        className="language-menu absolute end-0 top-[calc(100%+8px)] z-50 flex max-h-[min(340px,70dvh)] min-w-[220px] flex-col rounded-[20px] bg-surface p-1.5 shadow-[0_24px_60px_-16px_rgb(0_0_0/0.5)]"
      >
        {long ? (
          <input
            type="search"
            aria-label={t("languageSearch")}
            placeholder={t("languageSearch")}
            autoComplete="off"
            enterKeyHint="search"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              if (typed.trim() && listed[0]) choose(listed[0]);
            }}
            className="mb-1.5 h-12 w-full flex-none rounded-[14px] border-[1.5px] border-control-border bg-ink px-3 text-base text-pearl"
          />
        ) : null}
        <ul className="m-0 flex list-none flex-col gap-0.5 overflow-y-auto overscroll-contain p-0">
          {listed.map((locale) => {
            const isCurrent = locale === current;
            return (
              <li key={locale}>
                <button
                  type="button"
                  lang={locale}
                  aria-current={isCurrent || undefined}
                  onClick={() => choose(locale)}
                  className={`flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-[14px] border-0 px-3 text-start text-base font-medium text-pearl hover:bg-ink focus-visible:bg-ink ${isCurrent ? "bg-ink" : "bg-transparent"}`}
                >
                  <span
                    aria-hidden="true"
                    className="w-7 text-[12px] font-bold tracking-[0.04em] text-text-tertiary"
                  >
                    {locale.toUpperCase()}
                  </span>
                  <span className="flex-1">{NATIVE_NAMES[locale]}</span>
                  {isCurrent ? (
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
