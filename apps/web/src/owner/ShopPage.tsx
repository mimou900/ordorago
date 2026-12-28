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
  /** Over the shop: what can be done with it. */
  stage?: ReactNode;
  /** Drawn in place of the shop, in its colours. */
  scene?: ReactNode;
  /** The home: the shop comes first on a computer. Elsewhere, the work does. */
  home?: boolean;
  /** The way back (`BackButton`): always the first thing on the page. */
  back?: ReactNode;
  /** The other top corner: the account. */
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
