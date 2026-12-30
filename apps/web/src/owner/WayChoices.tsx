// Scan first, or what this location has used until now (decision 93).
import type { CounterMode } from "@ordorago/shared/schemas";
import { useTranslations } from "next-intl";
import { Choice } from "./Choice";
import { OneCode, ScanFirst, Ticket, TwoCodes } from "./CounterPictures";

export function WayChoices({
  before,
  way,
  onChoose,
}: {
  /** Saved for this location: not scan first. */
  before: CounterMode;
  way: CounterMode;
  onChoose(way: CounterMode): void;
}) {
  const t = useTranslations("counterSetup");
  const ts = useTranslations("settings");
  const old = {
    one: <OneCode scanMe={t("scanMe")} />,
    two: <TwoCodes />,
    tickets: <Ticket />,
    first: null,
  };
  return (
    <fieldset className="set-ways">
      <legend className="sr-only">{t("way")}</legend>
      <Choice
        name="counter"
        checked={way === "first"}
        label={t("first.when")}
        hint={t("first.what")}
        badge={ts("recommended")}
        picture={<ScanFirst />}
        onChoose={() => onChoose("first")}
      />
      <Choice
        name="counter"
        checked={way === before}
        label={t("old")}
        hint={t(`${before}.what`)}
        picture={old[before]}
        onChoose={() => onChoose(before)}
      />
    </fieldset>
  );
}
