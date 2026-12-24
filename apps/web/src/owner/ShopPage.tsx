// The frame of the owner's own pages: their shop above (or beside) the work.
import type { ReactNode } from "react";
import { paletteStyle, type Drawn } from "./look";
import { Shop } from "./Shop";

export function ShopPage({
  look,
  name,
  openWord,
  stage,
  children,
}: {
  look: Drawn;
  name: string;
  openWord?: string;
  /** Over the shop: progress, or what can be done with it. */
  stage?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="shop-page" style={paletteStyle(look)}>
      <div className="shop-split">
        <div className="shop-stage">
          {stage}
          <Shop look={look} name={name} {...(openWord ? { openWord } : {})} />
        </div>
        <main id="main" className="shop-panel">
          {children}
        </main>
      </div>
    </div>
  );
}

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
