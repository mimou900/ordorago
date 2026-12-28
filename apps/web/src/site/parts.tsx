// Small pieces the guide and the country pages share.
import type { ReactNode } from "react";
import { useSiteLinks } from "./links";

export const partHeading = "mt-14 mb-5 font-display text-[28px] leading-tight font-bold";
export const partText = "m-0 max-w-[64ch] text-[17px] leading-relaxed text-text-on-ink-card";

/** The page's one ask: the sign-up. */
export function StartButton({ children }: { children: ReactNode }) {
  return (
    <a
      href={useSiteLinks().start}
      className="inline-flex min-h-[52px] items-center justify-center rounded-pill bg-pearl px-7 text-[17px] font-semibold text-ink transition-transform duration-150 ease-out active:scale-[0.97]"
    >
      {children}
    </a>
  );
}
