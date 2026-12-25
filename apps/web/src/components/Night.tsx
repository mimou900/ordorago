// The photo screens before the owner's own shop: the start, the email code, and the code on a new
// tablet (docs/design/restaurant-area.html).
"use client";

import { useLayoutEffect, type ButtonHTMLAttributes, type ReactNode } from "react";
import "./night.css";

/** The tallest this screen has been at its width, across the steps of one visit. */
let tallest = { width: 0, height: 0 };

/**
 * Some phone browsers make the whole page shorter while the keyboard is open. The page keeps the
 * height it had, so the photo and the words stay where they are, under the keyboard, and are
 * exactly there when it closes. Turning the phone starts again.
 */
function useKeepsHeight() {
  useLayoutEffect(() => {
    // A computer has no keyboard on the screen, and its windows do get shorter
    if (!("ontouchstart" in window) && !(navigator.maxTouchPoints > 0)) return;
    const measure = () => {
      const { innerWidth: width, innerHeight: height } = window;
      if (tallest.width !== width) tallest = { width, height };
      else if (height > tallest.height) tallest.height = height;
      document.documentElement.style.setProperty("--tallest", `${tallest.height}px`);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
}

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
  useKeepsHeight();
  return (
    <div className="night-page always-dark">
      <div className="night">
        <img src="/site/closing.webp" alt="" width={1080} height={1352} fetchPriority="high" />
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
