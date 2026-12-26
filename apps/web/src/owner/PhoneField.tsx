"use client";

// A phone number and its country code. The code starts with the restaurant's country; a number
// typed or pasted with its own code changes it. Spaces, dashes, brackets and the 0 dialled at
// home are never a mistake. Checked when they leave the box, not while they type.
import { useTranslations } from "next-intl";
import { useId, useState, type RefObject } from "react";
import { ErrorText } from "@/components/ui";
import {
  callingCode,
  countryOfCode,
  PHONE_COUNTRIES,
  phoneExample,
  readPhone,
  withoutCode,
  type PhoneCountry,
  type PhoneProblem,
} from "@/lib/phone";
import { CountryPicker } from "./CountryPicker";

export interface TypedPhone {
  text: string;
  country: PhoneCountry;
}

export function PhoneField({
  label,
  value,
  onChange,
  problem,
  onProblem,
  inputRef,
  inputId,
}: {
  label: string;
  value: TypedPhone;
  onChange: (phone: TypedPhone) => void;
  problem: PhoneProblem | null;
  onProblem: (problem: PhoneProblem | null) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  inputId?: string;
}) {
  const t = useTranslations("contact");
  const errorId = useId();
  const [focused, setFocused] = useState(false);
  const example = phoneExample(value.country);
  const code = `+${callingCode(value.country)}`;

  const type = (text: string) => {
    const country = countryOfCode(text, value.country) ?? value.country;
    onChange({ text, country });
    // The message leaves as soon as the number is right
    if (problem && readPhone(text, country).ok) onProblem(null);
  };
  const leave = () => {
    setFocused(false);
    const read = readPhone(value.text, value.country);
    if (read.ok) {
      onChange({ text: withoutCode(value.text, read.country), country: read.country });
      onProblem(null);
    } else if (read.problem !== "empty") onProblem(read.problem);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="phone-row">
        <CountryPicker
          codes
          label={t("codes")}
          value={value.country}
          options={PHONE_COUNTRIES}
          onChange={(country) => {
            // Another code chosen by hand: the one typed in the box goes
            const text = withoutCode(value.text, value.country);
            onChange({ text, country });
            const read = readPhone(text, country);
            if (problem || text)
              onProblem(read.ok || read.problem === "empty" ? null : read.problem);
          }}
        />
        <label className="shop-field">
          <span>{label}</span>
          <input
            ref={inputRef}
            id={inputId}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            // Digits run left to right in Arabic too
            dir="ltr"
            maxLength={40}
            placeholder={focused && example ? t("phoneExample", { number: example }) : undefined}
            value={value.text}
            onChange={(e) => type(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={leave}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? errorId : undefined}
          />
        </label>
      </div>
      {problem ? <ErrorText id={errorId}>{t(`phone.${problem}`, { code })}</ErrorText> : null}
    </div>
  );
}
