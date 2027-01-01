// Scan first, or the counter takes the order first (decisions 93, 94). A location from before keeps
// its own older way as the other choice.
import type { CounterMode } from "@ordorago/shared/schemas";
import { useTranslations } from "next-intl";
import { Choice } from "./Choice";
import { OneCode, ScanFirst, Ticket, TwoCodes } from "./CounterPictures";

export function WayChoices({
  before,
  way,
  onChoose,
}: {
  /** What is saved for this location. */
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
  };
  const other = before === "first" ? "one" : before;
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
        checked={way === other}
        label={before === "first" ? t("orderFirst.when") : t("old")}
        hint={before === "first" ? t("orderFirst.what") : t(`${other}.what`)}
        picture={old[other]}
        onChoose={() => onChoose(other)}
      />
    </fieldset>
  );
}
