import { api } from "@/lib/api";

/**
 * The owner has their QR code now: a step of setting up is done. Nothing waits for it, and a lost
 * answer costs nothing: the guide offers the step again.
 */
export const taken = (branchId: string) =>
  void api(`/v1/branches/${branchId}/stand-printed`, { method: "POST", body: {} }).catch(() => {});
