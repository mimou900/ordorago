"use client";

import { GoButton } from "@/owner/ShopPage";
import { taken } from "./taken";

/** Opens the browser's Print dialog, which also saves the stand as a PDF. */
export function PrintButton({ label, branchId }: { label: string; branchId: string }) {
  return (
    <GoButton
      type="button"
      onClick={() => {
        taken(branchId);
        window.print();
      }}
    >
      {label}
    </GoButton>
  );
}
