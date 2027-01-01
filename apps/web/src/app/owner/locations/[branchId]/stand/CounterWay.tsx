"use client";

// The way every new restaurant works, for a location from before (decision 93): next to the code
// it changes. Once they scan first this goes away; the settings keep the choice (decision 94).
import type { CounterMode } from "@ordorago/shared/schemas";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { WayChoices } from "@/owner/WayChoices";
import { Fold } from "../Fold";

export function CounterWay({ branchId, counter }: { branchId: string; counter: CounterMode }) {
  const t = useTranslations("counterSetup");
  const ts = useTranslations("shop");
  const router = useRouter();
  const [way, setWay] = useState(counter);
  const [failed, setFailed] = useState(false);

  async function choose(next: CounterMode) {
    const before = way;
    setWay(next);
    setFailed(false);
    try {
      await api(`/v1/branches/${branchId}`, {
        method: "PATCH",
        body: { settings: { counter: next } },
      });
      // The sign says something else
      router.refresh();
    } catch {
      setWay(before);
      setFailed(true);
    }
  }

  return (
    <Fold icon="crowd" colours="cafe" title={t("way")} now={t(`${way}.what`)}>
      <WayChoices before={counter} way={way} onChoose={(next) => void choose(next)} />
      {failed ? <ErrorText alert>{ts("failed")}</ErrorText> : null}
    </Fold>
  );
}
