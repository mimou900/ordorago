"use client";

/** Opens the browser's Print dialog, which also saves the stand as a PDF. */
export function PrintButton({ label }: { label: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="min-h-[52px] flex-1 cursor-pointer rounded-pill border-0 bg-pearl text-base font-semibold text-ink"
    >
      {label}
    </button>
  );
}
