// The frame of the owner's own pages: their shop above (or beside) the work.
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { paletteStyle, type Drawn } from "./look";
import { Shop } from "./Shop";

export function ShopPage({
  look,
  name,
  openWord,
  stage,
  scene,
  home,
  back,
  corner,
  children,
}: {
  look: Drawn;
  name: string;
  openWord?: string;
  /** Over the shop: progress, or what can be done with it. */
  stage?: ReactNode;
  /** Drawn in place of the shop, in its colours. */
  scene?: ReactNode;
  /** The home: the shop comes first on a computer. While setting up, the work does. */
  home?: boolean;
  /** The way back (`BackButton`): always the first thing on the page. */
  back?: ReactNode;
  /** The other top corner: the account, or "I'll do this later". */
  corner?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={`shop-page ${home ? "shop-home" : ""}`} style={paletteStyle(look)}>
      {back}
      {corner}
      <div className="shop-split">
        <div className="shop-stage">
          {stage}
          {scene ?? <Shop look={look} name={name} {...(openWord ? { openWord } : {})} />}
        </div>
        <main id="main" className="shop-panel">
          {children}
        </main>
      </div>
    </div>
  );
}

export function GoButton(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...props} className="shop-go" />;
}

/** Setting up, from what they cook to the test order. */
export const SETUP_STEPS = 6;

/** Where the owner is in setting up: real steps only (rule 10). */
export function Steps({ now, total, label }: { now: number; total: number; label: string }) {
  return (
    <div className="shop-steps" role="img" aria-label={label}>
      {Array.from({ length: total }, (_, i) => (
        <i key={i} data-done={i < now || undefined} />
      ))}
    </div>
  );
}

/** Skipping a step of setting up: in the top corner, away from the step's own button. */
export function Later({
  label,
  href,
  onClick,
}: {
  label: string;
  /** The next step, never the one being put off. */
  href: string;
  onClick: () => void;
}) {
  return (
    <div className="shop-corner">
      <a href={href} className="shop-later" onClick={onClick}>
        {label}
      </a>
    </div>
  );
}
