// What a restaurant's plan allows today (decisions 61 and 64). One module, no database: the
// API counts the orders, this says what the count means. Passing a limit never stops an order.

export const PLANS = ["pilot", "new", "trial", "free", "pro", "own"] as const;
export type Plan = (typeof PLANS)[number];

export const TRIAL_DAYS = 30;
export const PRO_PER_DAY = 100;
export const FREE_PER_MONTH = 300;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface PlanState {
  /** The plan in force now: a trial that has ended is Free. */
  plan: Plan;
  /** Whole days still to come, today included; null outside a trial. */
  daysLeft: number | null;
  /** The free days have ended and no plan was chosen yet. */
  trialOver: boolean;
  /** Null means no limit. */
  limit: { orders: number; per: "day" | "month" } | null;
}

/** When a trial that starts now ends: on approval, so nobody loses days while waiting. */
export const trialEnd = (start: Date) => new Date(start.getTime() + TRIAL_DAYS * DAY_MS);

export function planState(org: { plan: string; trialEndsAt: Date | null }, now: Date): PlanState {
  const stored = (PLANS as readonly string[]).includes(org.plan) ? (org.plan as Plan) : "free";
  const left = org.trialEndsAt ? org.trialEndsAt.getTime() - now.getTime() : 0;
  const trialOver = stored === "trial" && left <= 0;
  const plan = trialOver ? "free" : stored;
  return {
    plan,
    daysLeft: plan === "trial" ? Math.ceil(left / DAY_MS) : null,
    trialOver,
    limit:
      plan === "trial" || plan === "pro"
        ? { orders: PRO_PER_DAY, per: "day" }
        : plan === "free"
          ? { orders: FREE_PER_MONTH, per: "month" }
          : null,
  };
}

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * A company number written any way: LT 123456789, 123456789 and lt-123456789 are one company,
 * and so are a French SIREN, SIRET and VAT number. Null when there is nothing to compare.
 */
export function companyKey(country: string, companyNumber: string | null): string | null {
  let key = plain(companyNumber ?? "").replace(/[^\p{L}\p{N}]/gu, "");
  const prefix = country.toLowerCase();
  if (key.startsWith(prefix)) key = key.slice(prefix.length);
  if (prefix === "fr") {
    if (/^\d{14}$/.test(key)) key = key.slice(0, 9);
    else if (/^[a-z0-9]{2}\d{9}$/.test(key)) key = key.slice(2);
  }
  return key.length >= 5 ? key : null;
}

/** Words that say "street", which people write, shorten or leave out. */
const STREET = new Set(["g", "gatve", "pr", "prospektas", "str", "street", "st", "r", "rue", "av"]);

/** The words of an address in one order, without accents, street words and postcodes. */
export function addressKey(address: string | null): string | null {
  const words = plain(address ?? "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !STREET.has(w) && w !== "lt" && !/^\d{4,}$/.test(w));
  // A town or a street alone is not a place
  if (words.length < 3 || !words.some((w) => /\d/.test(w))) return null;
  return [...new Set(words)].sort().join(" ");
}

interface Place {
  country: string;
  companyNumber: string | null;
  address: string | null;
}

/** The same restaurant (decision 64): the same company, or the same address. */
export function sameRestaurant(a: Place, b: Place): boolean {
  if (a.country !== b.country) return false;
  const company = companyKey(a.country, a.companyNumber);
  const address = addressKey(a.address);
  return (
    (company !== null && company === companyKey(b.country, b.companyNumber)) ||
    (address !== null && address === addressKey(b.address))
  );
}
