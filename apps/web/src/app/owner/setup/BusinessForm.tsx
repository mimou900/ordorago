"use client";

import type { Locale } from "@ordorago/shared/locales";
import { TRIAL_DAYS } from "@ordorago/shared/plan";
import { businessLinkSchema } from "@ordorago/shared/schemas";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ErrorText } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { COUNTRIES, firstLocation, type Country } from "@/lib/setup";
import { readPhone, type PhoneProblem } from "@/lib/phone";
import { AddressField, type AddressSearch } from "@/owner/AddressField";
import { BackButton } from "@/owner/BackButton";
import { CountryPicker } from "@/owner/CountryPicker";
import { draw } from "@/owner/look";
import { PhoneField, type TypedPhone } from "@/owner/PhoneField";
import { GoButton, ShopPage } from "@/owner/ShopPage";

type Field = "name" | "address" | "websiteUrl";
/** First the name on the sign, with the country already chosen; then what we need to check them. */
const PARTS: readonly (readonly Field[])[] = [["name"], ["address", "websiteUrl"]];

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
  return problems;
}

// Signing up (decision 88, docs/design/owner-easy-start.html): two short pages an owner can fill
// in from the sofa, and nothing to set up. Then ORDORAGO checks them (decision 49).
// The name goes up on the shop's sign as it is typed.
export function BusinessForm({
  defaultCountry,
  addressSearch = null,
  pickups,
}: {
  defaultCountry: Country;
  /** Address suggestions, when they are switched on. */
  addressSearch?: AddressSearch | null;
  /** "Collect it at the counter" in each language that is live, for their first location. */
  pickups: Partial<Record<Locale, string>>;
}) {
  const t = useTranslations("business");
  const ts = useTranslations("shop");
  const router = useRouter();
  const [values, setValues] = useState<Record<Field, string>>({
    name: "",
    address: "",
    websiteUrl: "",
  });
  const [country, setCountry] = useState<Country>(defaultCountry);
  const [picked, setPicked] = useState(false);
  const [phone, setPhone] = useState<TypedPhone>({ text: "", country: defaultCountry });
  const [phoneProblem, setPhoneProblem] = useState<PhoneProblem | null>(null);
  const [problems, setProblems] = useState<Partial<Record<Field, true>>>({});
  const [failed, setFailed] = useState(false);
  const [part, setPart] = useState<0 | 1>(0);
  const [pending, setPending] = useState(false);
  const refs = {
    name: useRef<HTMLInputElement>(null),
    address: useRef<HTMLInputElement>(null),
    websiteUrl: useRef<HTMLInputElement>(null),
  };
  const phoneRef = useRef<HTMLInputElement>(null);
  const base = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [part]);
  const errorId = (field: Field) => `${base}-${field}-error`;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const found = businessProblems(values);
    setProblems(found);
    const first = PARTS[part]?.find((f) => found[f]);
    if (first) {
      refs[first].current?.focus();
      return;
    }
    if (part === 0) {
      setProblems({});
      setPart(1);
      return;
    }
    const read = readPhone(phone.text, phone.country);
    if (!read.ok) {
      setPhoneProblem(read.problem);
      phoneRef.current?.focus();
      return;
    }
    setPending(true);
    setFailed(false);
    try {
      const name = values.name.trim();
      const create = () =>
        api("/v1/organizations", {
          method: "POST",
          body: {
            name,
            country,
            address: values.address.trim(),
            websiteUrl: withHttps(values.websiteUrl),
            phone: read.e164,
            branch: firstLocation(name, country, pickups),
          },
        });
      // Its address is random and hidden; on the rare clash, try once with a fresh one
      await create().catch((error: unknown) => {
        if (error instanceof ApiError && error.code === "slug_taken") return create();
        throw error;
      });
      router.push("/owner");
    } catch {
      setFailed(true);
      setPending(false);
    }
  }

  const textField = (
    field: Field,
    props: {
      autoComplete: string;
      inputMode?: "text" | "url";
      maxLength: number;
    },
  ) => (
    <div className="flex flex-col gap-2">
      <label className="shop-field">
        <span>{t(`${field}Label`)}</span>
        <input
          ref={refs[field]}
          type="text"
          inputMode={props.inputMode}
          autoComplete={props.autoComplete}
          value={values[field]}
          onChange={(e) => setValues((v) => ({ ...v, [field]: e.target.value }))}
          maxLength={props.maxLength}
          aria-invalid={problems[field] || undefined}
          aria-describedby={problems[field] ? errorId(field) : undefined}
        />
      </label>
      {problems[field] ? <ErrorText id={errorId(field)}>{t(`errors.${field}`)}</ErrorText> : null}
    </div>
  );

  return (
    <ShopPage
      look={draw(null)}
      name={values.name.trim() || ts("yourName")}
      back={
        part === 1 ? <BackButton label={t("nameLabel")} onClick={() => setPart(0)} /> : undefined
      }
    >
      <div>
        <h1 ref={heading} tabIndex={-1} className="outline-none">
          {t(part === 0 ? "nameTitle" : "findTitle")}
        </h1>
        {part === 1 ? (
          <p className="mt-2.5 mb-0 text-[17px] text-text-secondary">{t("findLede")}</p>
        ) : null}
      </div>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        {part === 0 ? (
          <>
            {textField("name", { autoComplete: "organization", maxLength: 120 })}
            <CountryPicker
              label={t("countryLabel")}
              value={country}
              options={COUNTRIES}
              onChange={(next) => {
                setCountry(next);
                // An address picked in Vilnius is not in France; one typed by hand is theirs to keep
                if (picked && next !== country) {
                  setValues((v) => ({ ...v, address: "" }));
                  setPicked(false);
                }
                // The phone is most likely from there too, unless they already typed one
                if (!phone.text.trim()) setPhone({ text: "", country: next });
              }}
            />
          </>
        ) : (
          <>
            <AddressField
              // Another country: nothing left of the last one's suggestions
              key={country}
              label={t("addressLabel")}
              value={values.address}
              onChange={(address, fromList) => {
                setValues((v) => ({ ...v, address }));
                setPicked(fromList);
              }}
              country={country}
              search={addressSearch}
              error={problems.address ? t("errors.address") : null}
              inputRef={refs.address}
            />
            {/* Not type="url": "bella.lt" is a fine answer, and a phone's keyboard has the letters */}
            {textField("websiteUrl", { autoComplete: "url", inputMode: "url", maxLength: 500 })}
            <PhoneField
              label={t("phoneLabel")}
              value={phone}
              onChange={setPhone}
              problem={phoneProblem}
              onProblem={setPhoneProblem}
              inputRef={phoneRef}
            />
          </>
        )}
        <div className="shop-end">
          <GoButton type="submit" disabled={pending}>
            {t(part === 0 ? "next" : pending ? "saving" : "create")}
          </GoButton>
          {part === 0 ? (
            <p className="m-0 text-center font-semibold">{t("free", { count: TRIAL_DAYS })}</p>
          ) : null}
        </div>
        {failed ? <ErrorText alert>{t("errors.generic")}</ErrorText> : null}
      </form>
    </ShopPage>
  );
}
