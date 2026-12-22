"use client";

// The product's one moment, played once as the page opens: the order is being prepared, then
// the phone turns READY, buzzes, and the O behind it fills with lime.
import { useLocale } from "next-intl";
import { useEffect, useState } from "react";
import { PhoneShot, shotLocale, StatusO } from "./screens";

export const READY_AFTER_MS = 1600;
const SCREENS = ["preparing", "ready"] as const;

export function HeroMoment({ alt }: { alt: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => setReady(true), still ? 0 : READY_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  const screen = ready ? "ready" : "preparing";
  return (
    <div className="relative flex justify-center">
      <StatusO
        screen={screen}
        className="top-[4%] w-[min(98vw,480px)] lg:top-[12%] lg:w-[min(42vw,540px)]"
      />
      <div className={ready ? "site-buzz" : ""}>
        <PhoneShot
          locale={shotLocale(useLocale())}
          screens={SCREENS}
          active={screen}
          alt={alt}
          eager
          className="w-[min(72vw,330px)] lg:w-[min(27vw,46svh,390px)]"
        />
      </div>
    </div>
  );
}
