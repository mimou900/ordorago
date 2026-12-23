"use client";

// One order from scan to "I'm coming". The phone stays pinned while the page scrolls through
// its three real screens; the words below change with it. All three steps are in the page for
// screen readers, whatever is on screen.
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { PHONE_SCREENS, PhoneShot, shotLocale, StatusO } from "./screens";
import { clamp01, useScrollFrame } from "./useScrollFrame";

export function Journey({ title }: { title: string }) {
  const t = useTranslations("site.home.journey");
  const locale = shotLocale(useLocale());
  const root = useRef<HTMLDivElement>(null);
  const bars = useRef<(HTMLSpanElement | null)[]>([]);
  const [step, setStep] = useState(0);
  const count = PHONE_SCREENS.length;

  useScrollFrame(root, (box, viewport) => {
    const progress = clamp01(-box.top / Math.max(1, box.height - viewport)) * count;
    setStep(Math.min(count - 1, Math.floor(progress)));
    bars.current.forEach((bar, n) => {
      if (bar) bar.style.transform = `scaleX(${clamp01(progress - n).toFixed(3)})`;
    });
  });

  const screen = PHONE_SCREENS[step] ?? "preparing";
  return (
    <div ref={root} data-pinned className="relative h-[300svh]">
      <div className="sticky top-0 mx-auto flex h-svh max-w-[1180px] flex-col items-center justify-between gap-4 overflow-hidden px-5 pt-[84px] pb-6 md:grid md:grid-cols-2 md:items-center md:gap-16 md:px-6 md:pb-10">
        {/* A size container: the phone takes the height the words leave, so it can never cover them */}
        <div className="relative flex min-h-0 w-full flex-1 items-center justify-center [container-type:size] md:order-2 md:h-full">
          <StatusO
            screen={screen}
            className="w-[min(98vw,56svh,480px,100cqh)] md:w-[min(44vw,68svh,560px)]"
          />
          <PhoneShot
            locale={locale}
            screens={PHONE_SCREENS}
            active={screen}
            className="w-[min(74vw,35svh,360px,63cqh)] md:w-[min(34vw,48svh,404px,63cqh)]"
          />
        </div>
        <div className="relative w-full max-w-[460px] md:max-w-none">
          <h2
            id="how-title"
            className="m-0 text-[15px] font-semibold text-text-secondary md:text-[18px]"
          >
            {title}
          </h2>
          <ol className="m-0 mt-2 grid list-none p-0 md:mt-5">
            {PHONE_SCREENS.map((key, n) => (
              <li
                key={key}
                className={`col-start-1 row-start-1 transition-[opacity,transform] duration-300 ease-out ${n === step ? "opacity-100" : `pointer-events-none opacity-0 ${n < step ? "-translate-y-3" : "translate-y-3"}`}`}
              >
                <h3 className="m-0 font-display text-[29px] leading-[1.08] font-bold tracking-[-0.02em] text-balance md:text-[clamp(38px,4.4vw,60px)] md:leading-[1.02] md:tracking-[-0.03em]">
                  {t(`${key}.title`)}
                </h3>
                <p className="mt-2 mb-0 max-w-[26em] text-[17px] leading-snug text-text-secondary md:mt-5 md:text-[21px]">
                  {t(`${key}.body`)}
                </p>
                {key === "preparing" && (
                  <p className="mt-2 mb-0 max-w-[30em] text-[15px] leading-snug text-text-secondary md:mt-4 md:text-[16px]">
                    {t("preparing.note")}
                  </p>
                )}
              </li>
            ))}
          </ol>
          <div aria-hidden="true" className="mt-5 flex gap-2 md:mt-10 md:max-w-[360px]">
            {PHONE_SCREENS.map((key, n) => (
              <span key={key} className="h-1.5 flex-1 overflow-hidden rounded-full bg-border">
                <span
                  ref={(node) => {
                    bars.current[n] = node;
                  }}
                  style={{ transform: "scaleX(0)" }}
                  className="site-undo-fill block h-full rounded-full bg-pearl"
                />
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
