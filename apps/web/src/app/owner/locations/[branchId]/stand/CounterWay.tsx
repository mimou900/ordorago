"use client";

// How busy the counter is, next to the code it changes (decision 88): it starts with one printed
// code, which fits most places, so nobody is asked before they can download it.
import { COUNTER_MODES, type CounterMode } from "@ordorago/shared/schemas";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { Choice } from "@/owner/Choice";
import { OneCode, ScanFirst, Ticket, TwoCodes } from "@/owner/CounterPictures";
import { Fold } from "../Fold";

export function CounterWay({ branchId, counter }: { branchId: string; counter: CounterMode }) {
  const t = useTranslations("counterSetup");
  const ts = useTranslations("shop");
  const router = useRouter();
  const [way, setWay] = useState(counter);
  const [failed, setFailed] = useState(false);
  const pictures = {
    one: <OneCode scanMe={t("scanMe")} />,
    two: <TwoCodes />,
    tickets: <Ticket />,
    first: <ScanFirst />,
  };

  async function choose(next: CounterMode) {
    const before = way;
    setWay(next);
    setFailed(false);
    try {
      await api(`/v1/branches/${branchId}`, {
        method: "PATCH",
        body: { settings: { counter: next } },
      });
      // Tickets are another page to print
      router.refresh();
    } catch {
      setWay(before);
      setFailed(true);
    }
  }

  return (
    <Fold icon="crowd" colours="cafe" title={t("busy")} now={t(`${way}.what`)}>
      <fieldset className="set-ways">
        <legend className="sr-only">{t("busy")}</legend>
        {COUNTER_MODES.map((mode) => (
          <Choice
            key={mode}
            name="counter"
            checked={way === mode}
            label={t(`${mode}.when`)}
            hint={t(`${mode}.what`)}
            picture={pictures[mode]}
            onChoose={() => void choose(mode)}
          />
        ))}
      </fieldset>
      {failed ? <ErrorText alert>{ts("failed")}</ErrorText> : null}
    </Fold>
  );
}
