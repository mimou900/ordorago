"use client";

// The restaurant's address. While it is typed, addresses of the chosen country come up to pick
// from (a combobox: arrows, Enter, Escape, or a tap). Only a help: any address can be typed, and
// without the service, or when it fails, this is a plain box.
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { ErrorText } from "@/components/ui";
import {
  MIN_LETTERS,
  searchUrl,
  suggestionsFrom,
  type Near,
  type Suggestion,
} from "@/lib/address-search";
import type { Country } from "@/lib/setup";

export interface AddressSearch {
  url: string;
  /** Roughly where the visitor is (10 km), and in which country. */
  near: (Near & { country: string }) | null;
}

/** Long enough that a word is typed before we ask, short enough to feel at once. */
const PAUSE_MS = 280;
/** Room for the box under the round buttons at the top. */
const TOP_PX = 84;

export function AddressField({
  label,
  value,
  onChange,
  country,
  search,
  error,
  inputRef,
  inputId,
}: {
  label: string;
  value: string;
  /** `picked`: from the list, so it is an address of `country`. */
  onChange: (address: string, picked: boolean) => void;
  country: Country;
  search: AddressSearch | null;
  error?: string | null;
  inputRef?: RefObject<HTMLInputElement | null>;
  inputId?: string;
}) {
  const t = useTranslations("contact");
  const id = useId();
  const [list, setList] = useState<Suggestion[]>([]);
  const [active, setActive] = useState(-1);
  const [said, setSaid] = useState<number | null>(null);
  const listed = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLDivElement>(null);
  /** What they typed themselves since the page opened or an address was picked. */
  const typing = useRef(false);
  /** The street they picked, and its town: its number is still to come. */
  const street = useRef<{ start: string; city: string } | null>(null);
  const needsNumber = street.current?.start === value;

  useEffect(() => {
    const text = value.trim();
    if (!search || !typing.current || text.length < MIN_LETTERS) return;
    const picked = street.current;
    const town = picked && value.startsWith(picked.start) ? `, ${picked.city}` : "";
    const near = search.near?.country === country ? search.near : null;
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(searchUrl(search.url, text + town, country, near), {
          signal: stop.signal,
          credentials: "omit",
          referrerPolicy: "no-referrer",
        });
        const found = response.ok ? suggestionsFrom(await response.json(), text, country) : [];
        if (stop.signal.aborted) return;
        // Typed in full already: nothing to offer, and a list would lie over the button below
        if (found.some((s) => !s.city && s.address.trim().toLowerCase() === text.toLowerCase())) {
          setList([]);
          setSaid(null);
          return;
        }
        setList(found);
        setActive(-1);
        setSaid(found.length);
      } catch {
        // Too slow, offline or down: they type it, as before
        if (!stop.signal.aborted) setList([]);
      }
    }, PAUSE_MS);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [value, country, search]);

  // The list opens under the box: on a phone it would be behind the keyboard
  const open = list.length > 0;
  useEffect(() => {
    const area = listed.current?.getBoundingClientRect();
    const top = field.current?.getBoundingClientRect().top ?? 0;
    if (!open || !area) return;
    const bottom = (window.visualViewport?.height ?? window.innerHeight) - 8;
    if (area.bottom > bottom && top > TOP_PX) {
      window.scrollBy({ top: Math.min(area.bottom - bottom, top - TOP_PX) });
    }
  }, [open, list]);

  const close = () => {
    setList([]);
    setActive(-1);
  };
  const pick = (s: Suggestion) => {
    typing.current = false;
    street.current = s.city ? { start: s.address, city: s.city } : null;
    onChange(s.address, true);
    close();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (!open) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      // One place more than the list: back in the box
      setActive((now) => ((now + 1 + step + list.length + 1) % (list.length + 1)) - 1);
    } else if (event.key === "Enter" && list[active]) {
      event.preventDefault();
      pick(list[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  };

  const errorId = `${id}-error`;
  const numberId = `${id}-number`;
  return (
    <div ref={field} className="relative flex flex-col gap-2">
      <label className="shop-field">
        <span>{label}</span>
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          // The browser's own list would lie over ours
          autoComplete={search ? "off" : "street-address"}
          maxLength={300}
          value={value}
          onChange={(e) => {
            typing.current = true;
            onChange(e.target.value, false);
            if (e.target.value.trim().length < MIN_LETTERS) close();
          }}
          onKeyDown={onKeyDown}
          onBlur={close}
          {...(search
            ? {
                role: "combobox",
                "aria-autocomplete": "list" as const,
                "aria-expanded": open,
                "aria-controls": `${id}-list`,
                "aria-activedescendant": active >= 0 ? `${id}-${active}` : undefined,
              }
            : {})}
          aria-invalid={error ? true : undefined}
          aria-describedby={
            [error ? errorId : null, needsNumber ? numberId : null].filter(Boolean).join(" ") ||
            undefined
          }
        />
      </label>
      {search ? (
        <>
          <div ref={listed} className="address-list" hidden={!open}>
            <ul id={`${id}-list`} role="listbox" aria-label={t("addressList")}>
              {list.map((s, i) => (
                <li
                  key={`${s.street}|${s.town}`}
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  // The box keeps the keyboard: they may still have a number to add
                  onPointerDown={(e) => e.preventDefault()}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(s)}
                >
                  <b>{s.street}</b>
                  <span>{s.town}</span>
                </li>
              ))}
            </ul>
            <p>{t("credit")}</p>
          </div>
          <p role="status" className="sr-only">
            {said === null ? "" : t("addresses", { count: said })}
          </p>
        </>
      ) : null}
      {needsNumber ? (
        <p id={numberId} className="m-0 text-sm text-text-tertiary">
          {t("addNumber")}
        </p>
      ) : null}
      {error ? <ErrorText id={errorId}>{error}</ErrorText> : null}
    </div>
  );
}
