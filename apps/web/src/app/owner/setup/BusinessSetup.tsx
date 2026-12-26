"use client";

import type { Look } from "@ordorago/shared/looks";
import { useState } from "react";
import type { Country } from "@/lib/setup";
import { useTranslations } from "next-intl";
import type { AddressSearch } from "@/owner/AddressField";
import { CookPicker } from "@/owner/CookPicker";
import { SETUP_STEPS, Steps } from "@/owner/ShopPage";
import { BusinessForm } from "./BusinessForm";

/** A new restaurant: what they cook, then their name on the shop's sign and their details. */
export function BusinessSetup({
  defaultCountry,
  addressSearch,
}: {
  defaultCountry: Country;
  addressSearch: AddressSearch | null;
}) {
  const t = useTranslations("shop");
  const [look, setLook] = useState<Look | null>(null);
  const [choosing, setChoosing] = useState(true);
  if (choosing || !look) {
    return (
      <CookPicker
        chosen={look}
        stage={
          <Steps now={1} total={SETUP_STEPS} label={t("step", { now: 1, total: SETUP_STEPS })} />
        }
        onChoose={(next) => {
          setLook(next);
          setChoosing(false);
        }}
      />
    );
  }
  return (
    <BusinessForm
      defaultCountry={defaultCountry}
      addressSearch={addressSearch}
      look={look}
      onBack={() => setChoosing(true)}
    />
  );
}
