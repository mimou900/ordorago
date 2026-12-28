"use client";

import type { Locale } from "@ordorago/shared/locales";
import { ApiError, api } from "@/lib/api";
import { firstLocation } from "@/lib/setup";
import type { Drawn } from "@/owner/look";
import { ReceiptQuestion } from "@/owner/ReceiptQuestion";

/** An approved restaurant without a location, from before sign-up made one (decision 88). */
export function FirstCounter({
  orgId,
  country,
  name,
  look,
  pickups,
}: {
  orgId: string;
  country: string;
  name: string;
  look: Drawn;
  pickups: Partial<Record<Locale, string>>;
}) {
  return (
    <ReceiptQuestion
      name={name}
      look={look}
      onAnswer={async (answer) => {
        const create = () => {
          const first = firstLocation(name, country, pickups);
          return api(`/v1/organizations/${orgId}/branches`, {
            method: "POST",
            body: { ...first, settings: { ...first.settings, ...answer } },
          });
        };
        await create().catch((error: unknown) => {
          if (error instanceof ApiError && error.code === "slug_taken") return create();
          throw error;
        });
        window.location.assign("/owner");
      }}
    />
  );
}
