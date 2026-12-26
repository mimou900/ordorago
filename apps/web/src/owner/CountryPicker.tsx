"use client";

// A country, chosen from a list that can be searched: by its name in the page's language, in
// English or in its own ("Lietuva"), by its two letters or its phone code. The browser writes
// the names (Intl.DisplayNames), so a new language needs no list of its own. The chosen one is
// always first. Used for where the restaurant is, and for the code of its phone number.
import { useLocale, useTranslations } from "next-intl";
import { useId, useMemo, useRef, useState } from "react";
import { callingCode, isPhoneCountry } from "@/lib/phone";

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\p{M}'’-]/gu, "")
    .toLowerCase();

const inLanguage = (locale: string, code: string) =>
  new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;

/** The country in the language spoken there. */
const ownName = (code: string) =>
  inLanguage(new Intl.Locale(`und-${code}`).maximize().language, code);

/** Two letters as a flag. A computer without flags shows the two letters. */
const flag = (code: string) =>
  String.fromCodePoint(...[...code].map((c) => 0x1f1a5 + c.charCodeAt(0)));

const codeOf = (country: string) => (isPhoneCountry(country) ? `+${callingCode(country)}` : "");

export function CountryPicker<C extends string>({
  value,
  options,
  onChange,
  label,
  describedBy,
  codes,
}: {
  value: C;
  options: readonly C[];
  onChange: (country: C) => void;
  label: string;
  describedBy?: string;
  /** For a phone number: small, with the calling code instead of the name. */
  codes?: boolean;
}) {
  const t = useTranslations("contact");
  const locale = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");

  // Only once it is opened: naming every country takes a moment on an old phone
  const all = useMemo(() => {
    if (!open) return [];
    const order = new Intl.Collator(locale);
    return options
      .map((code) => {
        const name = inLanguage(locale, code);
        const names = [name, inLanguage("en", code), ownName(code)].map(plain);
        return { code, name, dial: codeOf(code), names };
      })
      .sort((a, b) => order.compare(a.name, b.name));
  }, [open, options, locale]);

  const wanted = plain(typed.trim());
  const digits = wanted.replace(/^(\+|00)/, "");
  const found = wanted
    ? all
        .map((c) => {
          const starts =
            c.names.some((n) => n.startsWith(wanted)) ||
            c.code.toLowerCase() === wanted ||
            (/^\d+$/.test(digits) && c.dial.slice(1).startsWith(digits));
          return { c, rank: starts ? 0 : c.names.some((n) => n.includes(wanted)) ? 1 : 2 };
        })
        .filter((r) => r.rank < 2)
        .sort((a, b) => a.rank - b.rank)
        .map((r) => r.c)
    : [...all.filter((c) => c.code === value), ...all.filter((c) => c.code !== value)];

  const show = () => {
    setTyped("");
    setOpen(true);
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    // With a finger the list comes first: a keyboard over it would hide half of it
    if (window.matchMedia?.("(pointer: fine)").matches) search.current?.focus();
  };
  const choose = (code: C) => {
    onChange(code);
    dialog.current?.close();
  };

  const name = inLanguage(locale, value);
  return (
    <>
      <button
        ref={button}
        type="button"
        className={`shop-pick ${codes ? "shop-pick-code" : ""}`}
        aria-haspopup="dialog"
        aria-describedby={describedBy}
        aria-label={codes ? t("code", { country: name, code: codeOf(value) }) : undefined}
        onClick={show}
        // The server's names of a few countries differ from the browser's
        suppressHydrationWarning
      >
        {codes ? null : <span>{label}</span>}
        <b suppressHydrationWarning>
          <i aria-hidden="true">{flag(value)}</i>
          {codes ? <bdi>{codeOf(value)}</bdi> : ` ${name}`}
        </b>
      </button>
      <dialog
        ref={dialog}
        className="country-list"
        aria-labelledby={titleId}
        onClose={() => {
          setOpen(false);
          // Safari gives a tapped button no focus, so it has none to give back
          button.current?.focus();
        }}
        // A tap beside the list closes it
        onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
      >
        {open ? (
          <div className="country-box">
            <div className="country-top">
              <h2 id={titleId}>{label}</h2>
              <button type="button" aria-label={t("close")} onClick={() => dialog.current?.close()}>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            <label className="shop-field">
              <span>{t("search")}</span>
              <input
                ref={search}
                type="search"
                enterKeyHint="search"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  // The page's own form must not be sent by it
                  e.preventDefault();
                  if (wanted && found[0]) choose(found[0].code);
                }}
              />
            </label>
            <ul>
              {found.map((c) => (
                <li key={c.code}>
                  <button
                    type="button"
                    aria-current={c.code === value || undefined}
                    onClick={() => choose(c.code)}
                  >
                    <i aria-hidden="true">{flag(c.code)}</i>
                    <span>{c.name}</span>
                    {codes ? <bdi>{c.dial}</bdi> : null}
                  </button>
                </li>
              ))}
            </ul>
            <p role="status">{found.length ? "" : t("none")}</p>
          </div>
        ) : null}
      </dialog>
    </>
  );
}
