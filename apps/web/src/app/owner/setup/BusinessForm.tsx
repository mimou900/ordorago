"use client";

import { businessLinkSchema, businessPhoneSchema } from "@ordorago/shared/schemas";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, type FormEvent } from "react";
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
import { api } from "@/lib/api";
import { COUNTRIES, type Country } from "@/lib/setup";

type Field = "name" | "address" | "websiteUrl" | "phone";
const FIELDS: readonly Field[] = ["name", "address", "websiteUrl", "phone"];

/** "kepykla.lt" → "https://kepykla.lt": people rarely type the scheme. */
export function withHttps(link: string) {
  const trimmed = link.trim();
  if (!trimmed || /^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

/** Which fields are wrong, checked as the API checks them (decision 49). */
export function businessProblems(values: Record<Field, string>) {
  const problems: Partial<Record<Field, true>> = {};
  if (!values.name.trim()) problems.name = true;
  if (values.address.trim().length < 5) problems.address = true;
  if (!businessLinkSchema.safeParse(withHttps(values.websiteUrl)).success) {
    problems.websiteUrl = true;
  }
  if (!businessPhoneSchema.safeParse(values.phone).success) problems.phone = true;
  return problems;
}

// Decision 49: the business details ORDORAGO checks before a restaurant can take orders.
// Frame 1 of docs/design/owner-setup-guide.html.
export function BusinessForm({ defaultCountry }: { defaultCountry: Country }) {
  const t = useTranslations("business");
  const tt = useTranslations("tracker");
  const router = useRouter();
  const [values, setValues] = useState<Record<Field, string>>({
    name: "",
    address: "",
    websiteUrl: "",
    phone: "",
  });
  const [companyNumber, setCompanyNumber] = useState("");
  const [country, setCountry] = useState<Country>(defaultCountry);
  const [problems, setProblems] = useState<Partial<Record<Field, true>>>({});
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const refs = {
    name: useRef<HTMLInputElement>(null),
    address: useRef<HTMLInputElement>(null),
    websiteUrl: useRef<HTMLInputElement>(null),
    phone: useRef<HTMLInputElement>(null),
  };
  const base = useId();
  const errorId = (field: Field) => `${base}-${field}-error`;
  const hintId = (field: string) => `${base}-${field}-hint`;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const found = businessProblems(values);
    setProblems(found);
    const first = FIELDS.find((f) => found[f]);
    if (first) {
      refs[first].current?.focus();
      return;
    }
    setPending(true);
    setFailed(false);
    try {
      await api("/v1/organizations", {
        method: "POST",
        body: {
          name: values.name.trim(),
          country,
          address: values.address.trim(),
          websiteUrl: withHttps(values.websiteUrl),
          phone: values.phone.trim(),
          ...(companyNumber.trim() ? { companyNumber: companyNumber.trim() } : {}),
        },
      });
      router.push("/owner/setup/location");
    } catch {
      setFailed(true);
      setPending(false);
    }
  }

  const describedBy = (field: Field, hint?: boolean) =>
    [problems[field] ? errorId(field) : null, hint ? hintId(field) : null]
      .filter(Boolean)
      .join(" ") || undefined;

  const textField = (
    field: Field,
    props: {
      autoComplete: string;
      type?: "text" | "url" | "tel";
      inputMode?: "text" | "url" | "tel";
      maxLength: number;
      hint?: boolean;
      placeholder?: string;
    },
  ) => (
    <div className="flex flex-col gap-2">
      <label htmlFor={`${base}-${field}`} className={labelClass}>
        {t(`${field}Label`)}
      </label>
      <input
        ref={refs[field]}
        id={`${base}-${field}`}
        type={props.type ?? "text"}
        inputMode={props.inputMode}
        autoComplete={props.autoComplete}
        placeholder={props.placeholder}
        value={values[field]}
        onChange={(e) => setValues((v) => ({ ...v, [field]: e.target.value }))}
        maxLength={props.maxLength}
        aria-invalid={problems[field] || undefined}
        aria-describedby={describedBy(field, props.hint)}
        className={inputClass}
      />
      {props.hint ? <Hint id={hintId(field)}>{t(`${field}Hint`)}</Hint> : null}
      {problems[field] ? <ErrorText id={errorId(field)}>{t(`errors.${field}`)}</ErrorText> : null}
    </div>
  );

  return (
    <Screen
      top={
        <div className="flex flex-col gap-1.5">
          <Wordmark os={["done", "ring", "ring"]} label={tt("signedIn")} />
          <small className="text-[13px] text-text-tertiary" aria-hidden="true">
            {tt("steps")}
          </small>
        </div>
      }
    >
      <Heading title={t("title")} lede={t("lede")} />
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        {textField("name", { autoComplete: "organization", maxLength: 120 })}
        <div className="flex flex-col gap-2">
          <label htmlFor={`${base}-country`} className={labelClass}>
            {t("countryLabel")}
          </label>
          <select
            id={`${base}-country`}
            value={country}
            onChange={(e) => setCountry(e.target.value as Country)}
            aria-describedby={hintId("country")}
            className={inputClass}
          >
            {COUNTRIES.map((c) => (
              <option key={c} value={c}>
                {t(`countries.${c}`)}
              </option>
            ))}
          </select>
          <Hint id={hintId("country")}>{t("countryHint")}</Hint>
        </div>
        {textField("address", { autoComplete: "street-address", maxLength: 300, hint: true })}
        {textField("websiteUrl", {
          autoComplete: "url",
          type: "url",
          inputMode: "url",
          maxLength: 500,
          hint: true,
          placeholder: "https://",
        })}
        {textField("phone", { autoComplete: "tel", type: "tel", inputMode: "tel", maxLength: 30 })}
        <div className="flex flex-col gap-2">
          <label htmlFor={`${base}-company`} className={labelClass}>
            {t.rich("companyLabel", {
              optional: (chunks) => (
                <span className="font-normal text-text-tertiary">{chunks}</span>
              ),
            })}
          </label>
          <input
            id={`${base}-company`}
            autoComplete="off"
            value={companyNumber}
            onChange={(e) => setCompanyNumber(e.target.value)}
            maxLength={40}
            className={inputClass}
          />
        </div>
        <p className="m-0 rounded-card bg-surface px-4 py-3 text-[15px] text-text-secondary">
          {t("why")}
        </p>
        <PrimaryButton type="submit" disabled={pending}>
          {pending ? t("saving") : t("submit")}
        </PrimaryButton>
        {failed ? <ErrorText alert>{t("errors.generic")}</ErrorText> : null}
      </form>
    </Screen>
  );
}
