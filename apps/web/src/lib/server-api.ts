// Server components only: next/headers cannot be imported into the browser bundle.
import type { Plan } from "@ordorago/shared/plan";
import type { FixField } from "@ordorago/shared/schemas";
import type { Look } from "@ordorago/shared/looks";
import { cookies } from "next/headers";
import { rememberedLook } from "@/owner/look-cookie";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

/**
 * Server-side GET to the API on behalf of the visitor, forwarding only their cookies.
 * Returns null when they are not signed in (401) or the thing does not exist (404).
 */
export async function serverGet<T>(path: string): Promise<T | null> {
  const cookieHeader = (await cookies()).toString();
  const response = await fetch(`${API_URL}${path}`, {
    headers: cookieHeader ? { cookie: cookieHeader } : {},
    cache: "no-store",
  });
  if (response.status === 401 || response.status === 404) return null;
  if (!response.ok) throw new Error(`API ${path} answered ${response.status}`);
  return (await response.json()) as T | null;
}

/**
 * The caller's restaurants. The live server from before the looks sends none: then the look is
 * the one this device remembers (src/owner/look-cookie.ts).
 */
export async function getOrganizations(): Promise<Organization[]> {
  const orgs = (await serverGet<Organization[]>("/v1/organizations")) ?? [];
  const jar = await cookies();
  return orgs.map((org) =>
    org.look === undefined
      ? { ...org, look: rememberedLook(org.id, (name) => jar.get(name)?.value) }
      : org,
  );
}

export type PlanLimit = { orders: number; per: "day" | "month" };

export interface Organization {
  id: string;
  name: string;
  country: string;
  role: "owner" | "manager" | "staff";
  /** Decision 49: everything opens once ORDORAGO has approved the restaurant. */
  reviewStatus: "pending" | "approved" | "rejected";
  submittedAt: string | null;
  reviewedAt: string | null;
  /** What they cook (decision 62): null until chosen; absent on older answers. */
  look?: Look | null;
  /** What the plan allows today (decision 64); absent on older answers. */
  plan?: { plan: Plan; daysLeft: number | null; trialOver: boolean; limit: PlanLimit | null };
  /** Had its free days before and has not said yet how to go on. */
  returning?: boolean;
  /** What we asked the owner to correct before we decide (decision 65). */
  fix?: FixField[];
  /** What the owner sent us, while they can still correct it (decision 88). */
  details?: {
    address: string | null;
    websiteUrl: string | null;
    phone: string | null;
    /** A restaurant that had its free days before gets none by itself. */
    freeDays: boolean;
  } | null;
  /** We paused it: no new orders. */
  paused?: boolean;
}

/** Their restaurants whose dashboard is open: the ones ORDORAGO has approved. */
export const getOpenOrganizations = async () =>
  (await getOrganizations()).filter((o) => o.reviewStatus === "approved");

/** The restaurant's own logo (decision 73), and whether its plan has one. */
export interface OwnLogo {
  url: string | null;
  allowed: boolean;
}

export interface Branch {
  id: string;
  timezone: string;
  orgId: string;
  name: string;
  slug: string;
  pickupText: string;
  defaultLocale: string;
  /** Their QR code was taken; and all three first steps are done (decision 88). */
  standPrintedAt: string | null;
  liveAt: string | null;
  /** Review and social links shown after collecting; absent on older answers. */
  links?: Partial<
    Record<"review" | "instagram" | "facebook" | "tiktok" | "website", string | null>
  >;
  /** Customers' private star ratings: only on a single branch's answer. */
  ratings?: { days: number; count: number; average: number | null };
  settings: {
    numberFormat:
      | { kind: "range"; min: number; max: number }
      | { kind: "prefix"; prefix: string; digits: number };
    languages: string[];
    /** How a new order's number reaches the order QR screen; absent on older answers. */
    orderQr?: "staff" | "auto";
    /** How customers join (decision 63); absent on older answers. */
    counter?: "one" | "two" | "tickets" | "first";
    /** Who can open an order (decision 72); absent on older answers. */
    guard?: "open" | "added";
    place?: { lat: number; lng: number } | null;
  };
}
