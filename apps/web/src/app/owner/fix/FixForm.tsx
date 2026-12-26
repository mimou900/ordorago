"use client";

import { businessLinkSchema, FIX_FIELDS, type FixField } from "@ordorago/shared/schemas";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { readPhone, type PhoneProblem } from "@/lib/phone";
import type { Country } from "@/lib/setup";
import { AddressField, type AddressSearch } from "@/owner/AddressField";
import { PhoneField, type TypedPhone } from "@/owner/PhoneField";
import { GoButton } from "@/owner/ShopPage";
import { withHttps } from "../setup/BusinessForm";

/** Each field opens the right keyboard on a phone. */
const INPUT = {
  companyNumber: { inputMode: "text", autoComplete: "off", maxLength: 40 },
  websiteUrl: { inputMode: "url", autoComplete: "url", maxLength: 500 },
} as const;
const good: Record<Exclude<FixField, "phone">, (value: string) => boolean> = {
  companyNumber: (v) => v.length >= 5,
  address: (v) => v.length >= 5,
  websiteUrl: (v) => businessLinkSchema.safeParse(v).success,
};

export function FixForm({
  orgId,
  fields,
  country,
  addressSearch,
}: {
  orgId: string;
  fields: FixField[];
  country: Country;
  addressSearch: AddressSearch | null;
}) {
  const t = useTranslations("fix");
  const router = useRouter();
  const id = useId();
  const [values, setValues] = useState<Partial<Record<FixField, string>>>({});
  const [phone, setPhone] = useState<TypedPhone>({ text: "", country });
  const [phoneProblem, setPhoneProblem] = useState<PhoneProblem | null>(null);
  const [bad, setBad] = useState<FixField[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const asked = FIX_FIELDS.filter((f) => fields.includes(f));
  const read = readPhone(phone.text, phone.country);
  const valueOf = (f: FixField) =>
    f === "phone"
      ? read.ok
        ? read.e164
        : ""
      : f === "websiteUrl"
        ? withHttps(values[f] ?? "")
        : (values[f] ?? "").trim();

  async function send(event: FormEvent) {
    event.preventDefault();
    const wrong = asked.filter((f) => (f === "phone" ? !read.ok : !good[f](valueOf(f))));
    setBad(wrong);
    if (asked.includes("phone")) setPhoneProblem(read.ok ? null : read.problem);
    if (wrong[0]) return document.getElementById(`${id}-${wrong[0]}`)?.focus();
    setBusy(true);
    setFailed(false);
    try {
      await api(`/v1/organizations/${orgId}/fix`, {
        method: "POST",
        body: Object.fromEntries(asked.map((f) => [f, valueOf(f)])),
      });
      router.push("/owner");
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <form noValidate onSubmit={send} className="flex flex-col gap-[18px]">
      <div>
        <h1>{t("title")}</h1>
        <p className="mt-2.5 mb-0 text-[17px] text-text-secondary">{t("lede")}</p>
      </div>
      {asked.map((f) =>
        f === "phone" ? (
          <PhoneField
            key={f}
            label={t("fields.phone")}
            value={phone}
            onChange={setPhone}
            problem={phoneProblem}
            onProblem={setPhoneProblem}
            inputId={`${id}-phone`}
          />
        ) : f === "address" ? (
          <AddressField
            key={f}
            label={t("fields.address")}
            value={values.address ?? ""}
            onChange={(address) => setValues((v) => ({ ...v, address }))}
            country={country}
            search={addressSearch}
            error={bad.includes(f) ? t("errors.address") : null}
            inputId={`${id}-address`}
          />
        ) : (
          <div key={f} className="flex flex-col gap-2">
            <label className="shop-field">
              <span>{t(`fields.${f}`)}</span>
              <input
                id={`${id}-${f}`}
                type="text"
                {...INPUT[f]}
                value={values[f] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [f]: e.target.value }))}
                aria-invalid={bad.includes(f) || undefined}
                aria-describedby={bad.includes(f) ? `${id}-${f}-error` : undefined}
              />
            </label>
            {bad.includes(f) ? (
              <ErrorText id={`${id}-${f}-error`}>{t(`errors.${f}`)}</ErrorText>
            ) : null}
          </div>
        ),
      )}
      {failed ? <ErrorText>{t("failed")}</ErrorText> : null}
      <GoButton type="submit" disabled={busy}>
        {t("send")}
      </GoButton>
    </form>
  );
}
