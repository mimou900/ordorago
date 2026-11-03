"use client";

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

export function BusinessForm({ defaultCountry }: { defaultCountry: Country }) {
  const t = useTranslations("business");
  const tt = useTranslations("tracker");
  const router = useRouter();
  const [name, setName] = useState("");
  const [country, setCountry] = useState<Country>(defaultCountry);
  const [problem, setProblem] = useState<"nameRequired" | "generic" | null>(null);
  const [pending, setPending] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const ids = { nameError: useId(), countryHint: useId() };

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setProblem("nameRequired");
      nameRef.current?.focus();
      return;
    }
    setPending(true);
    setProblem(null);
    try {
      await api("/v1/organizations", { method: "POST", body: { name: name.trim(), country } });
      router.push("/owner/setup/location");
    } catch {
      setProblem("generic");
      setPending(false);
    }
  }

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
        <div className="flex flex-col gap-2">
          <label htmlFor="business-name" className={labelClass}>
            {t("nameLabel")}
          </label>
          <input
            ref={nameRef}
            id="business-name"
            autoComplete="organization"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
            aria-invalid={problem === "nameRequired" || undefined}
            aria-describedby={problem === "nameRequired" ? ids.nameError : undefined}
            className={inputClass}
          />
          {problem === "nameRequired" ? (
            <ErrorText id={ids.nameError}>{t("errors.nameRequired")}</ErrorText>
          ) : null}
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="country" className={labelClass}>
            {t("countryLabel")}
          </label>
          <select
            id="country"
            value={country}
            onChange={(e) => setCountry(e.target.value as Country)}
            aria-describedby={ids.countryHint}
            className={inputClass}
          >
            {COUNTRIES.map((c) => (
              <option key={c} value={c}>
                {t(`countries.${c}`)}
              </option>
            ))}
          </select>
          <Hint id={ids.countryHint}>{t("countryHint")}</Hint>
        </div>
        <PrimaryButton type="submit" disabled={pending}>
          {pending ? t("saving") : t("submit")}
        </PrimaryButton>
        {problem === "generic" ? <ErrorText alert>{t("errors.generic")}</ErrorText> : null}
      </form>
    </Screen>
  );
}
