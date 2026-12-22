"use client";

// Setting up, told with the logo: its three O's fill as the page scrolls, and the last one
// turns lime when the restaurant is ready (docs/design.md, the wordmark as a tracker).
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { clamp01, useScrollFrame } from "./useScrollFrame";

const STEPS = ["print", "stick", "tablet"] as const;

export function SetupSteps() {
  const t = useTranslations("site.home.setup");
  const root = useRef<HTMLOListElement>(null);
  const [done, setDone] = useState(0);
  useScrollFrame(root, (box, viewport) => {
    // Starts when the list is a fifth into the screen, done well before it leaves
    const progress = clamp01((viewport * 0.8 - box.top) / (viewport * 0.3 + box.height * 0.5));
    setDone(Math.floor(progress * STEPS.length + 0.02));
  });
  return (
    <ol
      ref={root}
      className="m-0 mt-12 flex list-none flex-col p-0 md:mt-20 md:grid md:grid-cols-3 md:gap-10"
    >
      {STEPS.map((step, n) => {
        const last = n === STEPS.length - 1;
        return (
          <li
            key={step}
            className="relative flex gap-5 pb-10 last:pb-0 md:flex-col md:gap-8 md:pb-0"
          >
            {last ? null : (
              <span
                aria-hidden="true"
                className="absolute start-[31px] top-[76px] bottom-2 w-0.5 bg-border md:start-[108px] md:-end-6 md:top-[45px] md:bottom-auto md:h-0.5 md:w-auto"
              />
            )}
            <span
              aria-hidden="true"
              className="relative grid size-16 flex-none place-items-center rounded-full border-[9px] border-pearl md:size-[92px] md:border-[13px]"
            >
              <span
                className={`absolute -inset-[9px] rounded-full transition-transform duration-400 ease-[cubic-bezier(0.23,1,0.32,1)] md:-inset-[13px] ${last ? "site-ready-dot" : "bg-pearl"} ${done > n ? "scale-100" : "scale-0"}`}
              />
              <span
                className={`relative font-display text-[24px] font-bold transition-colors duration-200 md:text-[34px] ${done <= n ? "text-pearl" : last ? "text-[#14161f]" : "text-ink"}`}
              >
                {n + 1}
              </span>
            </span>
            <div className="pt-1.5 md:pt-0">
              <h3 className="m-0 font-display text-[25px] leading-tight font-bold tracking-[-0.02em] md:text-[32px]">
                {t(`${step}.title`)}
              </h3>
              <p className="mt-2 mb-0 max-w-[22em] text-[17px] text-text-secondary md:text-[19px]">
                {t(`${step}.body`)}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
