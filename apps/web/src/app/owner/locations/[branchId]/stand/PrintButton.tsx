"use client";

import { GoButton } from "@/owner/ShopPage";

/** Opens the browser's Print dialog, which also saves the stand as a PDF. */
export function PrintButton({ label }: { label: string }) {
  return (
    <GoButton type="button" onClick={() => window.print()}>
      {label}
    </GoButton>
  );
}
