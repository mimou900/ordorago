"use client";

// The page's sections, behind one button on a phone and in a row on a wide screen.
import { useEffect, useRef, useState } from "react";

export function HeaderMenu({
  label,
  links,
}: {
  label: string;
  links: readonly (readonly [href: string, text: string])[];
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);

  return (
    <div ref={root} className="xl:hidden">
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls="site-menu"
        onClick={() => setOpen((o) => !o)}
        className="grid size-11 cursor-pointer place-items-center rounded-full border-0 bg-surface text-pearl"
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d={open ? "M6 6l12 12M18 6L6 18" : "M4 8.5h16M4 15.5h16"} />
        </svg>
      </button>
      <ul
        id="site-menu"
        hidden={!open}
        className="language-menu absolute inset-x-0 top-full m-0 list-none rounded-b-[32px] bg-ink px-5 pt-2 pb-6 shadow-[0_40px_60px_-20px_rgb(0_0_0/0.6)] [&:not([hidden])]:block"
      >
        {links.map(([href, text]) => (
          <li key={href} className="border-b border-solid border-divider last:border-0">
            <a
              href={href}
              onClick={() => setOpen(false)}
              className="flex min-h-[60px] items-center font-display text-[24px] font-bold text-pearl"
            >
              {text}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
