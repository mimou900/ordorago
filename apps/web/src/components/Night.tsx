// The photo screens before the owner's own shop: the start, the email code, and the code on a new
// tablet (docs/design/restaurant-area.html).
import type { ButtonHTMLAttributes, ReactNode } from "react";
import "./night.css";

export function NightPage({
  top,
  wide,
  children,
}: {
  top: ReactNode;
  /** Few words and big boxes, for a tablet across the counter. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="night-page always-dark">
      <div className="night">
        <img src="/site/closing.webp" alt="" width={1080} height={1352} />
        <div className="night-top">{top}</div>
        <main id="main" className={`night-low ${wide ? "night-wide" : ""}`}>
          {children}
        </main>
      </div>
    </div>
  );
}

export function NightButton(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...props} className="night-go" />;
}
