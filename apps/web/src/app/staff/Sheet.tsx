"use client";

// A dialog over the staff screen: focus stays inside, Escape closes it, and focus returns to
// what opened it.
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

export function Sheet({
  label,
  wide,
  onClose,
  children,
}: {
  label: string;
  /** Two columns: the keys and what they found. */
  wide?: boolean;
  onClose(): void;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    (box.current?.querySelector<HTMLElement>("[data-first]") ?? box.current)?.focus();
    return () => {
      const active = document.activeElement;
      if ((!active || active === document.body) && opener?.isConnected) opener.focus();
    };
  }, []);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab" || !box.current) return;
    const all = [...box.current.querySelectorAll<HTMLElement>("button:not([disabled]), select")];
    const at = all.indexOf(document.activeElement as HTMLElement);
    const leaving = event.shiftKey ? at <= 0 : at === all.length - 1;
    if (!leaving) return;
    event.preventDefault();
    all.at(event.shiftKey ? -1 : 0)?.focus();
  }

  return (
    <div className="staff-veil">
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={wide ? "staff-sheet staff-sheet-wide" : "staff-sheet"}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
    </div>
  );
}
