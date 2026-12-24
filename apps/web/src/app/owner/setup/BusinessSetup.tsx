"use client";

import type { Look } from "@ordorago/shared/looks";
import { useState } from "react";
import type { Country } from "@/lib/setup";
import { CookPicker } from "@/owner/CookPicker";
import { BusinessForm } from "./BusinessForm";

/** A new restaurant: what they cook, then their name on the shop's sign and their details. */
export function BusinessSetup({ defaultCountry }: { defaultCountry: Country }) {
  const [look, setLook] = useState<Look | null>(null);
  const [choosing, setChoosing] = useState(true);
  if (choosing || !look) {
    return (
      <CookPicker
        chosen={look}
        onChoose={(next) => {
          setLook(next);
          setChoosing(false);
        }}
      />
    );
  }
  return (
    <BusinessForm defaultCountry={defaultCountry} look={look} onBack={() => setChoosing(true)} />
  );
}
