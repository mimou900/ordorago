"use client";

// Light or dark for the website. Until the visitor picks, the site follows their system
// setting (CSS media query); their pick is kept on this device only (localStorage).
import { useEffect, useState } from "react";

type Theme = "light" | "dark";
const KEY = "ordorago-site-theme";

function root() {
  return document.querySelector<HTMLElement>(".site-theme");
}

export function ThemeToggle({ toLight, toDark }: { toLight: string; toDark: string }) {
  const [theme, setTheme] = useState<Theme>("dark");

  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(KEY);
    } catch {
      // Storage blocked: follow the system setting
    }
    if (saved === "light" || saved === "dark") {
      root()?.setAttribute("data-theme", saved);
      setTheme(saved);
    } else {
      setTheme(window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark");
    }
  }, []);

  const next: Theme = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      aria-label={next === "light" ? toLight : toDark}
      onClick={() => {
        root()?.setAttribute("data-theme", next);
        try {
          window.localStorage.setItem(KEY, next);
        } catch {
          // Not kept: fine for this visit
        }
        setTheme(next);
      }}
      className="grid size-11 place-items-center rounded-full text-pearl hover:bg-surface"
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {theme === "dark" ? (
          <>
            <circle cx="12" cy="12" r="4.5" />
            <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
          </>
        ) : (
          <path d="M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z" />
        )}
      </svg>
    </button>
  );
}
