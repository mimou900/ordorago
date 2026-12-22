// Buzzers against the customer's own phone: the old way small and pale with a dead buzzer, the
// new way as the big Ink card with the real READY screen.
import { useLocale, useTranslations } from "next-intl";
import { Wordmark } from "@/components/Wordmark";
import { PhoneShot, shotLocale, StatusO } from "./screens";

const ROWS = ["buy", "range", "lost", "coming"] as const;

export function Compare() {
  const t = useTranslations("site.home.compare");
  const locale = shotLocale(useLocale());
  return (
    <div className="mt-10 grid lg:mt-16 lg:grid-cols-[0.8fr_1.2fr] lg:items-center">
      <div className="mx-3 rounded-t-[32px] bg-surface px-6 pt-7 pb-14 lg:mx-0 lg:rounded-[36px] lg:py-10 lg:ps-10 lg:pe-16">
        <div className="flex items-center justify-between gap-4">
          <h3 className="m-0 font-display text-[22px] font-bold text-text-secondary lg:text-[26px]">
            {t("colPagers")}
          </h3>
          <DeadBuzzer />
        </div>
        <dl className="m-0 mt-5 grid gap-4">
          {ROWS.map((row) => (
            <div key={row} className="grid grid-cols-[22px_1fr] gap-x-3">
              <Cross />
              <dt className="text-[14px] text-text-tertiary">{t(`rows.${row}.label`)}</dt>
              <dd className="col-start-2 m-0 text-[18px] leading-snug text-text-secondary">
                {t(`rows.${row}.pagers`)}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="site-dark relative -mt-8 overflow-hidden rounded-[36px] bg-ink px-6 pt-9 text-pearl shadow-[0_50px_80px_-40px_rgb(20_22_31/0.7)] lg:-ms-8 lg:mt-0 lg:rounded-[44px] lg:p-14">
        <h3 className="m-0 leading-none">
          <Wordmark label={t("colUs")} size="card" />
        </h3>
        <dl className="relative m-0 mt-7 grid gap-5 lg:mt-10 lg:max-w-[52%] lg:gap-7">
          {ROWS.map((row) => (
            <div key={row}>
              <dt className="text-[14px] text-text-secondary lg:text-[15px]">
                {t(`rows.${row}.label`)}
              </dt>
              <dd className="m-0 mt-0.5 font-display text-[27px] leading-[1.1] font-bold tracking-[-0.02em] lg:text-[28px]">
                {t(`rows.${row}.us`)}
              </dd>
            </div>
          ))}
        </dl>
        {/* The phone rises from the card's bottom edge; its number stays in view */}
        <div className="relative mt-10 h-[300px] lg:absolute lg:end-12 lg:bottom-0 lg:mt-0 lg:h-[78%] lg:w-[33%]">
          <StatusO
            screen="ready"
            className="start-1/2 top-10 w-[290px] -translate-x-1/2 lg:w-[122%]"
          />
          <PhoneShot
            locale={locale}
            screens={["ready"]}
            active="ready"
            className="mx-auto w-[230px] lg:w-full"
          />
        </div>
      </div>
    </div>
  );
}

function Cross() {
  return (
    <svg
      aria-hidden="true"
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      className="row-span-2 mt-[9px] text-text-tertiary"
    >
      <path d="M7 7l10 10M17 7L7 17" />
    </svg>
  );
}

/** A round restaurant buzzer with its lights out and a crack across it. */
function DeadBuzzer() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 96 96"
      className="size-[84px] flex-none -rotate-12 lg:size-[104px]"
    >
      <circle cx="48" cy="51" r="42" className="fill-muted-line" />
      <circle cx="48" cy="46" r="42" className="fill-border" />
      <circle cx="48" cy="46" r="27" className="fill-surface" />
      {Array.from({ length: 10 }, (_, n) => (
        <circle
          key={n}
          cx={(48 + 34.5 * Math.cos((n * Math.PI) / 5)).toFixed(2)}
          cy={(46 + 34.5 * Math.sin((n * Math.PI) / 5)).toFixed(2)}
          r="3"
          className="fill-control-border"
        />
      ))}
      <path
        d="M62 6l-9 17 8 9-14 16 6 9-9 14"
        fill="none"
        strokeWidth="2.5"
        strokeLinejoin="round"
        className="stroke-control-border"
      />
    </svg>
  );
}
