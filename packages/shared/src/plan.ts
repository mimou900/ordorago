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

// Full-width digits, accents and invisible characters do not make it another restaurant
const plain = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\p{M}\p{Cf}]/gu, "")
    .toLowerCase();

/** Only the digits: a hint for our check when the country was written another way. */
export const companyDigits = (companyNumber: string | null) =>
  plain(companyNumber ?? "").replace(/\D/g, "");

/**
 * A company number written any way: LT 123456789, 123456789 and lt-123456789 are one company,
 * and so are a French SIREN, SIRET and VAT number. Null when there is nothing to compare.
 */
export function companyKey(country: string, companyNumber: string | null): string | null {
  let key = plain(companyNumber ?? "").replace(/[^\p{L}\p{N}]/gu, "");
  const prefix = country.toLowerCase();
  if (key.startsWith(prefix)) key = key.slice(prefix.length);
  // "UAB 123456789" is the number too: Lithuanian and French ones are digits only
  if (prefix === "lt") key = companyDigits(key);
  if (prefix === "fr") key = (/(\d{9})\d{5}$/.exec(key) ?? /(\d{9})$/.exec(key))?.[1] ?? key;
  // Words such as "none yet" are not a number, and must not match a stranger's "none yet"
  return companyDigits(key).length >= 5 ? key : null;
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

/** How long an owner pays for: each month, a year, or two years. */
export const TERMS = ["month", "year", "two-years"] as const;
export type Term = (typeof TERMS)[number];

export const PAID_PLANS = ["pro", "own", "multi"] as const;
export type PaidPlan = (typeof PAID_PLANS)[number];

/** Euros a month without VAT (decision 61); for Multi-branch, for each branch. */
export const PRICES: Record<PaidPlan, Record<Term, number>> = {
  pro: { month: 39, year: 29, "two-years": 19 },
  own: { month: 99, year: 79, "two-years": 59 },
  multi: { month: 35, year: 26, "two-years": 17 },
};
/** Two years come with these on top. */
export const EXTRA_MONTHS = 3;
/** What paying longer saves against paying monthly, rounded down so it is never too much. */
export const saving = (now: number, monthly: number) => Math.floor((1 - now / monthly) * 100) / 100;
/** Multi-branch: Pro in each branch, 10% off, and 20% off from five branches. */
export const MANY_BRANCHES = 5;
export const branchPrice = (term: Term, branches: number) =>
  branches < MANY_BRANCHES ? PRICES.multi[term] : Math.round(PRICES.pro[term] * 0.8);

/** The personalised design, once, when it is paid by the month. */
export const DESIGN_ONCE = 290;

/**
 * What an owner pays first, how many months that covers (two years come with `EXTRA_MONTHS`), and
 * what follows: a year at the one-year price, or the same again every month.
 */
export function priceOf(plan: PaidPlan, term: Term, branches = 1) {
  const each = (t: Term) =>
    plan === "multi" ? branchPrice(t, branches) * branches : PRICES[plan][t];
  return {
    first: each(term) * { month: 1, year: 12, "two-years": 24 }[term],
    months: { month: 1, year: 12, "two-years": 24 + EXTRA_MONTHS }[term],
    thenYear: term === "month" ? null : each("year") * 12,
    once: plan === "own" && term === "month" ? DESIGN_ONCE : 0,
  };
}
