"use client";

import type { Look } from "@ordorago/shared/looks";
import { businessLinkSchema, businessPhoneSchema } from "@ordorago/shared/schemas";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ErrorText, Hint, PrimaryButton, SecondaryButton } from "@/components/ui";
import { api } from "@/lib/api";
import { COUNTRIES, type Country } from "@/lib/setup";
import { draw } from "@/owner/look";
import { ShopPage, Steps } from "@/owner/ShopPage";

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
// The name goes up on the shop's sign as it is typed (docs/design/restaurant-area.html).
export function BusinessForm({
  defaultCountry,
  look,
  onBack,
}: {
  defaultCountry: Country;
  look: Look;
  onBack: () => void;
}) {
  const t = useTranslations("business");
  const ts = useTranslations("shop");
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
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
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
          look,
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
      <label className="shop-field">
        <span>{t(`${field}Label`)}</span>
        <input
          ref={refs[field]}
          type={props.type ?? "text"}
          inputMode={props.inputMode}
          autoComplete={props.autoComplete}
          placeholder={props.placeholder}
          value={values[field]}
          onChange={(e) => setValues((v) => ({ ...v, [field]: e.target.value }))}
          maxLength={props.maxLength}
          aria-invalid={problems[field] || undefined}
          aria-describedby={describedBy(field, props.hint)}
        />
      </label>
      {props.hint ? <Hint id={hintId(field)}>{t(`${field}Hint`)}</Hint> : null}
      {problems[field] ? <ErrorText id={errorId(field)}>{t(`errors.${field}`)}</ErrorText> : null}
    </div>
  );

  return (
    <ShopPage
      look={draw(look)}
      name={values.name.trim() || ts("yourName")}
      stage={<Steps now={2} total={3} label={ts("step", { now: 2, total: 3 })} />}
    >
      <div>
        <h1 ref={heading} tabIndex={-1} className="outline-none">
          {t("title")}
        </h1>
        <p className="mt-2.5 mb-0 text-[17px] text-text-secondary">{t("lede")}</p>
      </div>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        {textField("name", { autoComplete: "organization", maxLength: 120 })}
        <div className="flex flex-col gap-2">
          <label className="shop-field">
            <span>{t("countryLabel")}</span>
            <select
              value={country}
              onChange={(e) => setCountry(e.target.value as Country)}
              aria-describedby={hintId("country")}
            >
              {COUNTRIES.map((c) => (
                <option key={c} value={c}>
                  {t(`countries.${c}`)}
                </option>
              ))}
            </select>
          </label>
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
        <label className="shop-field">
          <span>
            {t.rich("companyLabel", {
              optional: (chunks) => <i className="not-italic">{chunks}</i>,
            })}
          </span>
          <input
            autoComplete="off"
            value={companyNumber}
            onChange={(e) => setCompanyNumber(e.target.value)}
            maxLength={40}
          />
        </label>
        <p className="m-0 rounded-card bg-surface px-4 py-3 text-[15px] text-text-secondary">
          {t("why")}
        </p>
        <PrimaryButton type="submit" disabled={pending}>
          {pending ? t("saving") : t("submit")}
        </PrimaryButton>
        <SecondaryButton type="button" onClick={onBack}>
          {ts("changeLook")}
        </SecondaryButton>
        {failed ? <ErrorText alert>{t("errors.generic")}</ErrorText> : null}
      </form>
    </ShopPage>
  );
}
