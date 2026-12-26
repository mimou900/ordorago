// What the admin API answers (apps/api/src/routes/admin.ts)
import type { Look } from "@ordorago/shared/looks";
import type { FixField } from "@ordorago/shared/schemas";
import type { Plan } from "@ordorago/shared/plan";

export interface ToCheck {
  id: string;
  name: string;
  country: string;
  look: Look | null;
  address: string | null;
  websiteUrl: string | null;
  phone: string | null;
  companyNumber: string | null;
  submittedAt: string | null;
  owners: string[];
  earlier: string | null;
  similar: string | null;
  newOwner: boolean;
  /** What we asked the owner to correct: we wait for them. */
  fix: FixField[];
}

export interface Restaurant {
  id: string;
  name: string;
  country: string;
  look: Look | null;
  phone: string | null;
  owners: string[];
  plan: Plan;
  daysLeft: number | null;
  paused: boolean;
  branches: number;
  orders: number;
  scanned: number;
  fewScans: boolean;
  tablets: number;
}

/** Money taken from their card, in cents. */
export interface Payment {
  id: string;
  cents: number;
  refundedCents: number;
  currency: string;
  paidAt: string;
}

export interface Health {
  databaseMs: number;
  lastOrderAt: string | null;
  lastAlertAt: string | null;
  alertsOnTime: boolean;
}
