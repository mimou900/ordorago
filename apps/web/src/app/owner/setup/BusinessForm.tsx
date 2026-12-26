"use client";

import type { Look } from "@ordorago/shared/looks";
import { businessLinkSchema } from "@ordorago/shared/schemas";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ErrorText, Hint } from "@/components/ui";
import { api } from "@/lib/api";
import { COUNTRIES, type Country } from "@/lib/setup";
import { readPhone, type PhoneProblem } from "@/lib/phone";
import { AddressField, type AddressSearch } from "@/owner/AddressField";
import { BackButton } from "@/owner/BackButton";
import { CountryPicker } from "@/owner/CountryPicker";
import { draw } from "@/owner/look";
import { rememberLook } from "@/owner/look-cookie";
import { PhoneField, type TypedPhone } from "@/owner/PhoneField";
import { GoButton, SETUP_STEPS, ShopPage, Steps } from "@/owner/ShopPage";

type Field = "name" | "address" | "websiteUrl";
/**
 * First the sign: name, country and address (the country first, so that addresses there can be
 * suggested). Then what we need to check them.
 */
const PARTS: readonly (readonly Field[])[] = [["name", "address"], ["websiteUrl"]];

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

// Decision 49: the business details ORDORAGO checks before a restaurant can take orders.
// The name goes up on the shop's sign as it is typed (docs/design/restaurant-area.html).
export function BusinessForm({
  defaultCountry,
  addressSearch = null,
  look,
  onBack,
}: {
  defaultCountry: Country;
  /** Address suggestions, when they are switched on. */
  addressSearch?: AddressSearch | null;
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
  });
  const [companyNumber, setCompanyNumber] = useState("");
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
  const hintId = (field: string) => `${base}-${field}-hint`;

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
      const org = await api<{
        id: string;
        returning?: boolean;
        look?: Look | null;
        plan?: object;
      }>("/v1/organizations", {
        method: "POST",
        body: {
          look,
          name: values.name.trim(),
          country,
          address: values.address.trim(),
          websiteUrl: withHttps(values.websiteUrl),
          phone: read.e164,
          ...(companyNumber.trim() ? { companyNumber: companyNumber.trim() } : {}),
        },
      });
      // The live server can't keep it yet
      if (look && org.look === undefined) rememberLook(org.id, look);
      // A server from before the plans has none to choose
      router.push(
        org.returning
          ? "/owner/welcome"
          : org.plan
            ? `/owner/plans?restaurant=${org.id}&setup=1`
            : "/owner/setup/location",
      );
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
      type?: "text" | "url";
      inputMode?: "text" | "url";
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
      openWord={ts("open")}
      back={
        <BackButton
          label={part === 0 ? ts("changeLook") : t("title")}
          onClick={() => (part === 0 ? onBack() : setPart(0))}
        />
      }
      stage={
        <Steps now={2} total={SETUP_STEPS} label={ts("step", { now: 2, total: SETUP_STEPS })} />
      }
    >
      <div>
        <h1 ref={heading} tabIndex={-1} className="outline-none">
          {t(part === 0 ? "title" : "checkTitle")}
        </h1>
        {part === 1 ? (
          <p className="mt-2.5 mb-0 text-[17px] text-text-secondary">{t("lede")}</p>
        ) : null}
      </div>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        {part === 0 ? (
          <>
            {textField("name", { autoComplete: "organization", maxLength: 120 })}
            <div className="flex flex-col gap-2">
              <CountryPicker
                label={t("countryLabel")}
                value={country}
                options={COUNTRIES}
                describedBy={hintId("country")}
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
              <Hint id={hintId("country")}>{t("countryHint")}</Hint>
            </div>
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
          </>
        ) : (
          <>
            {textField("websiteUrl", {
              autoComplete: "url",
              type: "url",
              inputMode: "url",
              maxLength: 500,
              hint: true,
              placeholder: "https://",
            })}
            <PhoneField
              label={t("phoneLabel")}
              value={phone}
              onChange={setPhone}
              problem={phoneProblem}
              onProblem={setPhoneProblem}
              inputRef={phoneRef}
            />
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
          </>
        )}
        <div className="shop-end">
          <GoButton type="submit" disabled={pending}>
            {part === 0 ? t("thatsUs") : pending ? t("saving") : t("submit")}
          </GoButton>
        </div>
        {failed ? <ErrorText alert>{t("errors.generic")}</ErrorText> : null}
      </form>
    </ShopPage>
  );
}
