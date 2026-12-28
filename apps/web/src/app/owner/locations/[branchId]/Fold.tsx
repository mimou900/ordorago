// One part of the settings: a big card that says what it is and what it is set to now. Tap to
// open it; opening another closes it, so there is never a long form.
import type { ReactNode } from "react";
import { foodOf, type FoodKind } from "@ordorago/shared/foods";
import { paletteStyle } from "@/owner/look";
import "./settings.css";

const ICONS = {
  shop: <path d="M4 10v10h16V10M3 10l2-6h14l2 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0z" />,
  receipt: <path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" />,
  crowd: (
    <>
      <circle cx="9" cy="8" r="4" />
      <path d="M2 21a7 7 0 0 1 14 0M16 4a4 4 0 0 1 0 8M19 15a7 7 0 0 1 3 6" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18" />
    </>
  ),
  qr: <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2M20 14v6h-6" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  star: <path d="m12 3 2.8 5.8 6.2.9-4.5 4.4 1.1 6.3L12 17.4l-5.6 3 1.1-6.3L3 9.7l6.2-.9z" />,
  screens: (
    <>
      <rect x="3" y="4" width="18" height="13" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </>
  ),
  shield: <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6zM8.5 12l2.5 2.5 4.5-5" />,
  key: (
    <>
      <circle cx="8" cy="15" r="5" />
      <path d="m12 11 8-8M16 7l3 3" />
    </>
  ),
} as const;
export type FoldIcon = keyof typeof ICONS;

export function Disc({ icon, colours }: { icon: FoldIcon; colours: FoodKind }) {
  return (
    <span className="set-disc" style={paletteStyle(foodOf(colours))}>
      <svg
        width="26"
        height="26"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {ICONS[icon]}
      </svg>
    </span>
  );
}

export function Fold({
  icon,
  colours,
  title,
  now,
  lede,
  children,
}: {
  icon: FoldIcon;
  colours: FoodKind;
  title: string;
  /** What it is set to, in a few letters. */
  now?: ReactNode;
  lede?: string;
  children: ReactNode;
}) {
  return (
    <details className="set-card" name="settings">
      <summary>
        <Disc icon={icon} colours={colours} />
        <span className="set-what">
          <h2>{title}</h2>
          {now ? <small>{now}</small> : null}
        </span>
        <svg className="set-arrow" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="m6 9 6 6 6-6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </summary>
      <div className="set-body">
        {lede ? <p className="m-0 text-[15px] text-text-secondary">{lede}</p> : null}
        {children}
      </div>
    </details>
  );
}
