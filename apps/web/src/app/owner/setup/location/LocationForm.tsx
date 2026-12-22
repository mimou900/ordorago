"use client";

import type { Locale } from "@ordorago/shared/locales";
import type { NumberFormat } from "@ordorago/shared/number-format";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useId, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ErrorText,
  Heading,
  Hint,
  PrimaryButton,
  Screen,
  inputClass,
  labelClass,
} from "@/components/ui";
import { Wordmark } from "@/components/Wordmark";
import { NATIVE_NAMES } from "@/i18n/locales";
import { ApiError, api } from "@/lib/api";
import { makeSlug, previewNumber, timezoneOptions } from "@/lib/setup";

type Problem = "nameRequired" | "pickupRequired" | "numbers" | "generic";

const choiceClass =
  "flex cursor-pointer items-start gap-3.5 rounded-card border-[1.5px] border-control-border p-4 has-[:checked]:border-pearl has-[:checked]:bg-surface has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-3 has-[:focus-visible]:outline-pearl";
const radioClass = "mt-0.5 size-[22px] flex-none accent-pearl focus-visible:outline-none";

export function LocationForm(props: {
  orgId: string;
  liveLocales: readonly Locale[];
  defaultLanguages: Locale[];
  defaultTimezone: string;
  defaultPickup: string;
}) {
  const t = useTranslations("location");
  const tt = useTranslations("tracker");
  const router = useRouter();
  const ids = {
    name: useId(),
    pickup: useId(),
    numbers: useId(),
    main: useId(),
    tz: useId(),
    error: useId(),
  };
  const nameRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState("");
  const [pickup, setPickup] = useState(props.defaultPickup);
  const [kind, setKind] = useState<"range" | "prefix">("range");
  const [min, setMin] = useState("1");
  const [max, setMax] = useState("999");
  const [prefix, setPrefix] = useState("A");
  const [digits, setDigits] = useState("3");
  const [languages, setLanguages] = useState<Locale[]>(props.defaultLanguages);
  const [main, setMain] = useState<Locale>(props.defaultLanguages[0] ?? "en");
  const [timezone, setTimezone] = useState(props.defaultTimezone);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [pending, setPending] = useState(false);

  const format: NumberFormat =
    kind === "range"
      ? { kind, min: Number(min), max: Number(max) }
      : { kind, prefix: prefix.trim().toUpperCase(), digits: Number(digits) };
  const preview = previewNumber(format);
  const addable = props.liveLocales.filter((l) => !languages.includes(l));
  const zones = useMemo(
    () => timezoneOptions(props.defaultTimezone, Intl.DateTimeFormat().resolvedOptions().timeZone),
    [props.defaultTimezone],
  );

  function removeLanguage(locale: Locale) {
    setLanguages((list) => list.filter((l) => l !== locale));
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const invalid: Problem | null = !name.trim()
      ? "nameRequired"
      : !pickup.trim()
        ? "pickupRequired"
        : preview === null
          ? "numbers"
          : null;
    if (invalid) {
      setProblem(invalid);
      if (invalid === "nameRequired") nameRef.current?.focus();
      return;
    }
    setPending(true);
    setProblem(null);
    const body = (slug: string) => ({
      name: name.trim(),
      slug,
      timezone,
      defaultLocale: main,
      pickupText: pickup.trim(),
      settings: { numberFormat: format, languages },
    });
    try {
      let created: { id: string };
      try {
        created = await api(`/v1/organizations/${props.orgId}/branches`, {
          method: "POST",
          body: body(makeSlug(name)),
        });
      } catch (error) {
        // The slug is random and hidden; on the rare clash, try once with a fresh one
        if (!(error instanceof ApiError && error.code === "slug_taken")) throw error;
        created = await api(`/v1/organizations/${props.orgId}/branches`, {
          method: "POST",
          body: body(makeSlug(name)),
        });
      }
      router.push(`/owner/setup/done?branch=${created.id}`);
    } catch {
      setProblem("generic");
      setPending(false);
    }
  }

  const fieldError = (which: Problem) =>
    problem === which ? <ErrorText id={ids.error}>{t(`errors.${which}`)}</ErrorText> : null;

  return (
    <Screen
      top={
        <div className="flex flex-col gap-1.5">
          <Wordmark os={["done", "done", "ring"]} label={tt("business")} />
          <small className="text-[13px] text-text-tertiary" aria-hidden="true">
            {tt("steps")}
          </small>
        </div>
      }
    >
      <Heading title={t("title")} lede={t("lede")} />
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <label htmlFor={ids.name} className={labelClass}>
            {t("nameLabel")}
          </label>
          <input
            ref={nameRef}
            id={ids.name}
            value={name}
            maxLength={120}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={problem === "nameRequired" || undefined}
            aria-describedby={`${ids.name}-hint${problem === "nameRequired" ? ` ${ids.error}` : ""}`}
            className={inputClass}
          />
          <Hint id={`${ids.name}-hint`}>{t("nameHint")}</Hint>
          {fieldError("nameRequired")}
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor={ids.pickup} className={labelClass}>
            {t("pickupLabel")}
          </label>
          <input
            id={ids.pickup}
            value={pickup}
            maxLength={200}
            onChange={(e) => setPickup(e.target.value)}
            aria-invalid={problem === "pickupRequired" || undefined}
            aria-describedby={`${ids.pickup}-hint${problem === "pickupRequired" ? ` ${ids.error}` : ""}`}
            className={inputClass}
          />
          <Hint id={`${ids.pickup}-hint`}>{t("pickupHint")}</Hint>
          {fieldError("pickupRequired")}
        </div>

        <fieldset className="m-0 flex flex-col gap-2.5 border-0 p-0">
          <legend className={`${labelClass} mb-2`}>{t("numbers.legend")}</legend>
          <label className={choiceClass}>
            <input
              type="radio"
              name="kind"
              checked={kind === "range"}
              onChange={() => setKind("range")}
              className={radioClass}
            />
            <span className="flex flex-1 flex-col">
              <span className="font-semibold">{t("numbers.rangeTitle")}</span>
              <span className="text-sm text-text-secondary">{t("numbers.rangeExample")}</span>
            </span>
          </label>
          {kind === "range" ? (
            <div className="grid grid-cols-2 gap-2.5 ps-4">
              <NumberField
                id={`${ids.numbers}-min`}
                label={t("numbers.from")}
                value={min}
                onChange={setMin}
              />
              <NumberField
                id={`${ids.numbers}-max`}
                label={t("numbers.to")}
                value={max}
                onChange={setMax}
              />
            </div>
          ) : null}
          <label className={choiceClass}>
            <input
              type="radio"
              name="kind"
              checked={kind === "prefix"}
              onChange={() => setKind("prefix")}
              className={radioClass}
            />
            <span className="flex flex-1 flex-col">
              <span className="font-semibold">{t("numbers.prefixTitle")}</span>
              <span className="text-sm text-text-secondary">{t("numbers.prefixExample")}</span>
            </span>
          </label>
          {kind === "prefix" ? (
            <div className="grid grid-cols-2 gap-2.5 ps-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${ids.numbers}-prefix`} className="text-[13px] font-semibold">
                  {t("numbers.prefixLabel")}
                </label>
                <input
                  id={`${ids.numbers}-prefix`}
                  value={prefix}
                  maxLength={3}
                  autoCapitalize="characters"
                  onChange={(e) => setPrefix(e.target.value)}
                  className={`${inputClass} h-12 text-base`}
                />
              </div>
              <NumberField
                id={`${ids.numbers}-digits`}
                label={t("numbers.digitsLabel")}
                value={digits}
                onChange={setDigits}
              />
            </div>
          ) : null}
          <div
            className="flex items-baseline justify-between gap-3 rounded-input bg-surface px-[18px] py-3.5"
            aria-live="polite"
          >
            <small className="text-[13px] text-text-tertiary">{t("numbers.previewLabel")}</small>
            {preview ? (
              <b
                dir="ltr"
                className="font-display text-[32px] leading-none font-bold tracking-[0.04em]"
              >
                {preview}
              </b>
            ) : (
              <span className="text-sm font-medium text-coral-text">
                {t("numbers.previewInvalid")}
              </span>
            )}
          </div>
          {fieldError("numbers")}
        </fieldset>

        <fieldset className="m-0 border-0 p-0">
          <legend className={labelClass}>{t("languages.legend")}</legend>
          <ul
            aria-label={t("languages.listLabel")}
            className="m-0 mt-2 list-none overflow-hidden rounded-card border-[1.5px] border-control-border p-0"
          >
            {languages.map((locale) => (
              <li
                key={locale}
                className="flex min-h-14 items-center justify-between gap-3 border-t border-divider ps-[18px] pe-2 first:border-t-0"
              >
                <span>
                  <span lang={locale} className="font-semibold">
                    {NATIVE_NAMES[locale]}
                  </span>
                  {locale === main ? (
                    <span className="ms-2 text-[13px] text-text-tertiary">
                      {t("languages.main")}
                    </span>
                  ) : null}
                </span>
                {locale !== main ? (
                  <button
                    type="button"
                    onClick={() => removeLanguage(locale)}
                    aria-label={t("languages.removeLabel", { language: NATIVE_NAMES[locale] })}
                    className="min-h-11 cursor-pointer rounded-pill border-0 bg-transparent px-3 text-sm font-medium text-text-secondary underline underline-offset-3"
                  >
                    {t("languages.remove")}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
          {addable.length > 0 ? (
            <div className="mt-3 flex flex-col gap-2">
              <label htmlFor={`${ids.main}-add`} className={labelClass}>
                {t("languages.add")}
              </label>
              <select
                id={`${ids.main}-add`}
                value=""
                onChange={(e) => {
                  const next = e.target.value as Locale;
                  if (next) setLanguages((list) => [...list, next]);
                }}
                className={inputClass}
              >
                <option value="">{t("languages.choose")}</option>
                {addable.map((locale) => (
                  <option key={locale} value={locale} lang={locale}>
                    {NATIVE_NAMES[locale]}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <Hint>{t("languages.hint")}</Hint>
        </fieldset>

        <div className="flex flex-col gap-2">
          <label htmlFor={ids.main} className={labelClass}>
            {t("languages.mainLabel")}
          </label>
          <select
            id={ids.main}
            value={main}
            onChange={(e) => setMain(e.target.value as Locale)}
            aria-describedby={`${ids.main}-hint`}
            className={inputClass}
          >
            {languages.map((locale) => (
              <option key={locale} value={locale} lang={locale}>
                {NATIVE_NAMES[locale]}
              </option>
            ))}
          </select>
          <Hint id={`${ids.main}-hint`}>{t("languages.mainHint")}</Hint>
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor={ids.tz} className={labelClass}>
            {t("timezone.label")}
          </label>
          <select
            id={ids.tz}
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            aria-describedby={`${ids.tz}-hint`}
            className={inputClass}
          >
            {zones.map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </select>
          <Hint id={`${ids.tz}-hint`}>{t("timezone.hint")}</Hint>
        </div>

        <PrimaryButton type="submit" disabled={pending}>
          {pending ? t("saving") : t("submit")}
        </PrimaryButton>
        {problem === "generic" ? <ErrorText alert>{t("errors.generic")}</ErrorText> : null}
        <p className="m-0 text-center text-xs text-text-tertiary">{t("later")}</p>
      </form>
    </Screen>
  );
}

function NumberField(props: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={props.id} className="text-[13px] font-semibold">
        {props.label}
      </label>
      <input
        id={props.id}
        inputMode="numeric"
        pattern="[0-9]*"
        value={props.value}
        onChange={(e) => props.onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
        className={`${inputClass} h-12 text-base`}
      />
    </div>
  );
}
