// Paying for a plan (decision 71). An owner chooses a plan while signing up and adds a card on
// Stripe's own page: nothing is charged. The subscription is made once ORDORAGO has approved the
// restaurant, with the free days before its first payment.
//
// Our database says what was decided, and it is written down before Stripe is asked for
// anything. reconcile() then looks at everything Stripe has for this restaurant, ends what is not
// wanted and starts what is missing. It may stop halfway: the next run finishes the job. No
// database connection is held while Stripe answers; a short lease keeps runs one after another.
import { randomUUID } from "node:crypto";
import { and, eq, isNull, lt, or, schema, sql, type Database } from "@ordorago/db";
import { priceOf, type PaidPlan, type Term } from "@ordorago/shared/plan";
import type { Env } from "./env.ts";
import { isDeleted } from "./delete-restaurant.ts";
import { ApiError, notFound } from "./errors.ts";
import { StripeError, createStripe, type Stripe } from "./stripe.ts";

type BillingRow = typeof schema.billing.$inferSelect;
type OrgRow = typeof schema.organizations.$inferSelect;
interface Subscription {
  id: string;
  status: string;
  cancel_at_period_end: boolean;
  schedule: string | null;
  metadata: Record<string, string>;
  items: { data: { current_period_end: number }[] };
}
/** Money that was taken from a card. Amounts in cents. */
interface Charge {
  id: string;
  customer: string | null;
  paid: boolean;
  amount_captured: number;
  amount_refunded: number;
  currency: string;
  created: number;
}
interface PaymentMethod {
  id: string;
  type: string;
  card?: { brand: string; last4: string };
  sepa_debit?: { last4: string };
}

/** Past its free days: paid, or Stripe is still trying to be paid. */
const BILLED = new Set(["active", "past_due", "unpaid", "paused"]);
/** Stripe bills a plan that has no free days left a few minutes from now. */
const SOON_S = 5 * 60;
/** Longer than one run can take: a server that stopped halfway blocks nobody for long. */
const LEASE_S = 180;
const WAIT_MS = 250;
const WAITS = 40;
const ENDED = new Set(["canceled", "incomplete_expired"]);
const paidPlanOf = (plan: PaidPlan) => (plan === "own" ? ("own" as const) : ("pro" as const));

/** Months later on the same day, or on the month's last day: how Stripe counts months too. */
export function addMonths(from: Date, months: number): Date {
  const to = new Date(from);
  to.setUTCDate(1);
  to.setUTCMonth(to.getUTCMonth() + months);
  const last = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() + 1, 0)).getUTCDate();
  to.setUTCDate(Math.min(from.getUTCDate(), last));
  return to;
}

const unavailable = () =>
  new ApiError(502, "payments_unavailable", "The payment page didn't answer. Try again.");

export function createBilling(deps: {
  env: Pick<Env, "STRIPE_SECRET_KEY" | "STRIPE_API_URL" | "WEB_URL">;
  db: Database;
  log: { error(object: unknown, message: string): void };
}) {
  const { env, db, log } = deps;
  const { billing, organizations } = schema;
  const stripe: Stripe | null = env.STRIPE_SECRET_KEY
    ? createStripe({ key: env.STRIPE_SECRET_KEY, url: env.STRIPE_API_URL })
    : null;
  const live = env.STRIPE_SECRET_KEY?.includes("_live_") ?? false;
  const need = () => {
    if (!stripe) throw new ApiError(409, "payments_off", "Card payments are not open yet.");
    return stripe;
  };
  /** Stripe's own words stay out of our answers. */
  async function asking<T>(orgId: string, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof StripeError) {
        log.error({ err: error, orgId }, "stripe did not do it");
        throw unavailable();
      }
      throw error;
    }
  }

  const orgOf = async (orgId: string) => {
    const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId));
    if (!org) throw notFound("Organization not found.");
    return org;
  };
  const rowOf = async (orgId: string) =>
    (await db.select().from(billing).where(eq(billing.orgId, orgId)))[0];

  /** One run at a time for each restaurant. Waiting holds no database connection. */
  async function alone<T>(orgId: string, work: () => Promise<T>): Promise<T> {
    const leaseId = randomUUID();
    for (let i = 0; ; i += 1) {
      const [mine] = await db
        .update(billing)
        .set({ leaseId, leaseUntil: sql`now() + make_interval(secs => ${LEASE_S})` })
        .where(
          and(
            eq(billing.orgId, orgId),
            or(isNull(billing.leaseUntil), lt(billing.leaseUntil, sql`now()`)),
          ),
        )
        .returning({ leaseUntil: billing.leaseUntil });
      if (mine) {
        try {
          return await asking(orgId, work);
        } finally {
          // Only our own: after a very long run it may be somebody else's by now
          await db
            .update(billing)
            .set({ leaseUntil: null })
            .where(and(eq(billing.orgId, orgId), eq(billing.leaseId, leaseId)));
        }
      }
      if (i >= WAITS) throw new ApiError(409, "try_again", "Busy. Try again in a moment.");
      await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
    }
  }

  async function customerOf(api: Stripe, org: OrgRow): Promise<string> {
    if (org.stripeCustomerId) return org.stripeCustomerId;
    const { id } = await api.post<{ id: string }>(
      "/customers",
      { metadata: { org: org.id } },
      `customer-${org.id}`,
    );
    await db
      .update(organizations)
      .set({ stripeCustomerId: id })
      .where(eq(organizations.id, org.id));
    await api.post(`/customers/${id}`, { name: org.name });
    return id;
  }

  /** The card Stripe would use now: the owner may have changed it on Stripe's page. */
  async function syncCard(api: Stripe, orgId: string, customer: string) {
    const { invoice_settings: settings } = await api.get<{
      invoice_settings?: { default_payment_method: PaymentMethod | null };
    }>(`/customers/${customer}`, { expand: ["invoice_settings.default_payment_method"] });
    const method = settings?.default_payment_method ?? null;
    await db
      .update(billing)
      .set({
        paymentMethodId: method?.id ?? null,
        cardBrand: method ? (method.card?.brand ?? method.type) : null,
        cardLast4: method?.card?.last4 ?? method?.sepa_debit?.last4 ?? null,
      })
      .where(eq(billing.orgId, orgId));
    return method !== null;
  }

  /** Everything Stripe has for this restaurant that is not over, whoever wrote it down. */
  const subscriptionsOf = async (api: Stripe, orgId: string, customer: string) =>
    (
      await api.get<{ data: Subscription[] }>("/subscriptions", { customer, limit: 100 })
    ).data.filter((s) => s.metadata["org"] === orgId && !ENDED.has(s.status));

  /** The designs still to be charged: only what we put there, by our own mark. */
  const waitingItems = async (api: Stripe, customer: string) =>
    (
      await api.get<{ data: { id: string; metadata: Record<string, string> }[] }>("/invoiceitems", {
        customer,
        pending: true,
        limit: 100,
      })
    ).data.filter((i) => i.metadata["design"]);

  async function end(api: Stripe, sub: Subscription) {
    try {
      await api.delete(`/subscriptions/${sub.id}`);
    } catch (error) {
      if (!(error instanceof StripeError && error.status === 404)) throw error;
    }
  }

  /** Ends every plan now, also a paid one. Written down first, so no later run starts it again. */
  async function endPlan(api: Stripe, orgId: string, customer: string) {
    const now = new Date();
    await db
      .update(billing)
      .set({ cancelledAt: now, updatedAt: now })
      .where(and(eq(billing.orgId, orgId), isNull(billing.cancelledAt)));
    for (const sub of await subscriptionsOf(api, orgId, customer)) await end(api, sub);
  }

  /** The things we sell, made at Stripe the first time each is needed. */
  async function product(api: Stripe, id: string, name: string) {
    try {
      await api.post("/products", { id, name });
    } catch (error) {
      if (!(error instanceof StripeError && error.code === "resource_already_exists")) throw error;
    }
    return id;
  }

  async function start(api: Stripe, org: OrgRow, customer: string, row: BillingRow) {
    const price = priceOf(row.plan, row.term);
    const productId = await product(
      api,
      `ordorago_${row.plan}`,
      row.plan === "own" ? "ORDORAGO Personalised" : "ORDORAGO Pro",
    );
    const every = (euros: number, interval: "month" | "year", count: number) => ({
      quantity: 1,
      price_data: {
        currency: "eur",
        product: productId,
        unit_amount: euros * 100,
        recurring: { interval, interval_count: count },
      },
    });
    // Free days they have count even if the page could not promise them (a checked new owner)
    const free = org.trialEndsAt?.getTime() ?? 0;
    const trialEnd = Math.floor(Math.max(free, Date.now() + SOON_S * 1000) / 1000);
    const metadata = { org: org.id, for: keyOf(row) };
    // Asked again after a lost answer: the same subscription, not a second one. Once the time
    // differs, reconcile() finds the first one in Stripe's list instead
    const once = `start-${org.id}-${keyOf(row)}-${row.chosenAt.getTime()}-${trialEnd}`;
    const after = (months: number) =>
      Math.floor(addMonths(new Date(trialEnd * 1000), months).getTime() / 1000);
    let id: string;
    if (row.term === "two-years") {
      // 24 months paid at once cover 27; after that, a year at a time
      const plan = await api.post<{ subscription: string }>(
        "/subscription_schedules",
        {
          customer,
          start_date: "now",
          end_behavior: "release",
          default_settings: { collection_method: "charge_automatically" },
          metadata,
          phases: [
            {
              items: [every(price.first, "month", price.months)],
              trial_end: trialEnd,
              end_date: after(price.months),
              proration_behavior: "none",
              metadata,
            },
            {
              items: [every(price.thenYear ?? 0, "year", 1)],
              end_date: after(price.months + 12),
              proration_behavior: "none",
              metadata,
            },
          ],
        },
        once,
      );
      id = plan.subscription;
    } else {
      const made = await api.post<Subscription>(
        "/subscriptions",
        {
          customer,
          trial_end: trialEnd,
          trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
          items: [every(price.first, row.term, 1)],
          metadata,
        },
        once,
      );
      id = made.id;
    }
    return api.get<Subscription>(`/subscriptions/${id}`);
  }

  /** The design is charged with the first payment, not today: it waits on the subscription. */
  async function design(api: Stripe, customer: string, sub: Subscription | null) {
    const [plan, term] = (sub?.metadata["for"] ?? "").split(":") as [PaidPlan, Term];
    const once = sub?.status === "trialing" ? priceOf(plan, term).once : 0;
    const items = await waitingItems(api, customer);
    const ours = items.find((i) => i.metadata["design"] === sub?.id);
    // Of a plan that ended before its first payment
    for (const item of items) if (item !== ours) await api.delete(`/invoiceitems/${item.id}`);
    if (sub && once && !ours) {
      await api.post(
        "/invoiceitems",
        {
          customer,
          subscription: sub.id,
          currency: "eur",
          amount: once * 100,
          description: "ORDORAGO Personalised: your design",
          metadata: { design: sub.id },
        },
        `design-${sub.id}`,
      );
    }
  }

  /** Has this subscription ever been paid? A first payment that fails gives nothing. */
  const everPaid = async (api: Stripe, sub: Subscription) =>
    (
      await api.get<{ data: { amount_paid: number }[] }>("/invoices", {
        subscription: sub.id,
        status: "paid",
        limit: 100,
      })
    ).data.some((i) => i.amount_paid > 0);

  /** Makes Stripe match what was decided. Runs alone; every step can be repeated. */
  async function reconcile(api: Stripe, orgId: string) {
    let org = await orgOf(orgId);
    if (!org.stripeCustomerId) return;
    const customer = org.stripeCustomerId;
    await syncCard(api, orgId, customer);
    const row = await rowOf(orgId);
    if (!row) return;
    const approved = org.reviewStatus === "approved";
    // A paid one first: if there are ever two, that is the one to keep
    const all = (await subscriptionsOf(api, orgId, customer)).sort(
      (a, b) => Number(b.status === "active") - Number(a.status === "active"),
    );
    let kept: Subscription | null = null;
    for (const sub of all) {
      const billed = BILLED.has(sub.status);
      const wanted =
        approved &&
        !kept &&
        (billed
          ? // Paid time stays theirs to its end; a plan nobody pays for can stop now
            row.cancelledAt === null ||
            // Cancelled in the free days, but Stripe could not be told in time: nothing is taken
            (sub.status === "active" && (await everPaid(api, sub)))
          : row.cancelledAt === null && keyOf(row) === sub.metadata["for"]);
      if (wanted) kept = sub;
      else await end(api, sub);
    }
    if (kept?.status === "active" && row.cancelledAt && !kept.cancel_at_period_end) {
      if (kept.schedule) await api.post(`/subscription_schedules/${kept.schedule}/release`);
      kept = await api.post<Subscription>(`/subscriptions/${kept.id}`, {
        cancel_at_period_end: true,
      });
    }
    if (!kept && mayStart(org, row, new Date())) kept = await start(api, org, customer, row);
    await design(api, customer, kept);
    const paidPlan =
      kept?.status === "active" || (kept?.status === "past_due" && (await everPaid(api, kept)))
        ? paidPlanOf((kept.metadata["for"] ?? "").split(":")[0] as PaidPlan)
        : null;

    const ends = kept?.items.data[0]?.current_period_end;
    const now = new Date();
    await db
      .update(billing)
      .set({
        subscriptionId: kept?.id ?? null,
        // A choice starts one subscription. When that one is over, only a new choice starts another
        ...(kept ? { subscribedFor: kept.metadata["for"] ?? null } : {}),
        status: kept?.status ?? null,
        stopsAtEnd: kept?.cancel_at_period_end ?? false,
        periodEndsAt: ends ? new Date(ends * 1000) : null,
        ...(kept?.cancel_at_period_end && !row.cancelledAt ? { cancelledAt: now } : {}),
        updatedAt: now,
      })
      .where(eq(billing.orgId, orgId));
    // Read again: approving or refusing may have happened while Stripe answered
    org = await orgOf(orgId);
    const next =
      paidPlan ??
      (org.plan === "pro" || org.plan === "own"
        ? org.trialEndsAt && org.trialEndsAt > now
          ? "trial"
          : "free"
        : org.plan);
    if (next !== org.plan) {
      await db
        .update(organizations)
        .set({ plan: next })
        .where(and(eq(organizations.id, orgId), eq(organizations.plan, org.plan)));
    }
  }

  async function settle(orgId: string) {
    const row = await rowOf(orgId);
    if (!row) return;
    if (!stripe) {
      // Started without its keys, the review tool must not say all is well
      if (row.subscriptionId) throw new Error("this restaurant pays, and Stripe's key is missing");
      return;
    }
    await alone(orgId, () => reconcile(stripe, orgId));
  }

  const orgOfCustomer = async (customer: string) =>
    (
      await db
        .select({ id: organizations.id })
        .from(organizations)
        .where(eq(organizations.stripeCustomerId, customer))
    )[0]?.id;

  return {
    ready: stripe !== null,
    live,
    settle,

    /**
     * Keeps the owner's choice; answers Stripe's page for the card, or null if none is needed.
     * `freeDays`: what their page said. If that is no longer so, nothing is kept.
     */
    async choose(
      orgId: string,
      choice: { plan: PaidPlan; term: Term; freeDays: boolean },
    ): Promise<string | null> {
      const first = await orgOf(orgId);
      if (choice.freeDays !== freeDaysOf(first, new Date())) {
        throw new ApiError(409, "terms_changed", "The free days changed. Look again.");
      }
      const { plan, term, freeDays } = choice;
      const fresh = { plan, term, freeDays, chosenAt: new Date() };
      await db
        .insert(billing)
        .values({ orgId, ...fresh })
        .onConflictDoNothing();
      return alone(orgId, async () => {
        const org = await orgOf(orgId);
        if (isDeleted(org)) throw notFound("Organization not found.");
        // Asked at Stripe, not here: the first payment may be a minute old
        if (stripe && org.stripeCustomerId) {
          const all = await subscriptionsOf(stripe, orgId, org.stripeCustomerId);
          if (all.some((s) => BILLED.has(s.status))) {
            throw new ApiError(409, "already_paying", "This restaurant already pays for a plan.");
          }
        }
        await db
          .update(billing)
          .set({ ...fresh, cancelledAt: null, subscribedFor: null, updatedAt: new Date() })
          .where(eq(billing.orgId, orgId));
        if (!stripe) return null;
        if (plan === "multi") {
          await reconcile(stripe, orgId);
          return null;
        }
        const customer = await customerOf(stripe, org);
        if (await syncCard(stripe, orgId, customer)) {
          await reconcile(stripe, orgId);
          return null;
        }
        const back = `${env.WEB_URL}/owner/plans?restaurant=${orgId}`;
        const session = await stripe.post<{ url: string }>("/checkout/sessions", {
          mode: "setup",
          currency: "eur",
          customer,
          client_reference_id: orgId,
          success_url: `${back}&card=added`,
          cancel_url: back,
        });
        return session.url;
      });
    },

    /** Our card page came back: from Stripe's signed event only. */
    async cardAdded(customer: string, intentId: string) {
      const api = need();
      const orgId = await orgOfCustomer(customer);
      if (!orgId) return;
      await alone(orgId, async () => {
        const intent = await api.get<{
          status: string;
          customer: string | null;
          payment_method: string | null;
        }>(`/setup_intents/${intentId}`);
        if (intent.status !== "succeeded" || intent.customer !== customer) return;
        if (!intent.payment_method) return;
        await api.post(`/customers/${customer}`, {
          invoice_settings: { default_payment_method: intent.payment_method },
        });
        await reconcile(api, orgId);
      });
    },

    /** Something changed at Stripe for this customer. */
    async customerChanged(customer: string) {
      const orgId = await orgOfCustomer(customer);
      if (orgId) await settle(orgId);
    },

    /** Before the first payment nothing is ever charged; after it, the paid time stays theirs. */
    async cancel(orgId: string) {
      // Written down first: whatever Stripe answers, no later run starts or keeps the plan
      const write = () =>
        db
          .update(billing)
          .set({ cancelledAt: new Date(), updatedAt: new Date() })
          .where(and(eq(billing.orgId, orgId), isNull(billing.cancelledAt)));
      const row = await rowOf(orgId);
      if (!row) return;
      // Never say "cancelled" where Stripe can't be told
      const api = row.subscriptionId ? need() : stripe;
      await write();
      if (!api) return;
      await alone(orgId, async () => {
        // Again: a choice sent at the same moment may have taken it away while we waited
        await write();
        await reconcile(api, orgId);
      });
    },

    /** Stripe's own page to change the card and find the invoices. */
    async portal(orgId: string): Promise<string> {
      const api = need();
      const org = await orgOf(orgId);
      if (!org.stripeCustomerId) throw notFound("No card yet.");
      const customer = org.stripeCustomerId;
      return asking(orgId, async () => {
        const known = await api.get<{ data: { id: string; metadata: Record<string, string> }[] }>(
          "/billing_portal/configurations",
          { active: true, limit: 100 },
        );
        const ours =
          known.data.find((c) => c.metadata["app"] === "ordorago") ??
          (await api.post<{ id: string }>(
            "/billing_portal/configurations",
            {
              features: {
                invoice_history: { enabled: true },
                payment_method_update: { enabled: true },
              },
              metadata: { app: "ordorago" },
            },
            "portal-configuration",
          ));
        const { url } = await api.post<{ url: string }>("/billing_portal/sessions", {
          customer,
          configuration: ours.id,
          return_url: `${env.WEB_URL}/owner/plans?restaurant=${orgId}`,
        });
        return url;
      });
    },

    /** What this restaurant has paid, newest first (our admin page, decision 82). */
    async payments(orgId: string) {
      const { stripeCustomerId: customer } = await orgOf(orgId);
      if (!customer) return [];
      const api = need();
      const { data } = await asking(orgId, () =>
        api.get<{ data: Charge[] }>("/charges", { customer, limit: 100 }),
      );
      return data
        .filter((c) => c.paid && c.amount_captured > 0)
        .map((c) => ({
          id: c.id,
          cents: c.amount_captured,
          refundedCents: c.amount_refunded,
          currency: c.currency,
          paidAt: new Date(c.created * 1000).toISOString(),
        }));
    },

    /**
     * Gives back what is left of one payment. `cents` is what the admin saw and confirmed. With
     * `stop`, the plan ends now too: paid time that was given back is not theirs any more.
     */
    async refund(orgId: string, choice: { payment: string; cents: number; stop: boolean }) {
      const api = need();
      const { stripeCustomerId: customer } = await orgOf(orgId);
      if (!customer) throw notFound("Payment not found.");
      // One run at a time: a second tap finds nothing left to give back
      await alone(orgId, async () => {
        const charge = await api
          .get<Charge>(`/charges/${choice.payment}`)
          .catch((error: unknown) => {
            if (error instanceof StripeError && error.status === 404) return null;
            throw error;
          });
        if (charge?.customer !== customer) throw notFound("Payment not found.");
        const left = charge.amount_captured - charge.amount_refunded;
        if (left > 0) {
          if (left !== choice.cents) {
            throw new ApiError(409, "amount_changed", "The amount changed. Look again.");
          }
          // The plan first: if the answer about the money is lost, no card is charged again
          if (choice.stop) await endPlan(api, orgId, customer);
          // Stripe itself never gives back more than was paid, also if this is asked again
          const { status } = await api.post<{ status: string }>("/refunds", {
            charge: charge.id,
            amount: left,
            reason: "requested_by_customer",
            metadata: { org: orgId },
          });
          if (status === "failed" || status === "canceled") {
            throw new StripeError(502, status, "Stripe did not refund it");
          }
        } else if (!choice.stop) {
          throw new ApiError(409, "already_refunded", "This was given back already.");
        }
        if (!choice.stop) return;
        if (left === 0) await endPlan(api, orgId, customer);
        await reconcile(api, orgId);
      });
    },

    /**
     * Before a restaurant is deleted: its plan ends and Stripe forgets its card. Answers the
     * Stripe customer that was closed. Payments stay in Stripe, as the accounts need them.
     */
    async close(orgId: string): Promise<string | null> {
      const { stripeCustomerId: customer } = await orgOf(orgId);
      if (!customer) return null;
      const api = need();
      await alone(orgId, async () => {
        // Closed by an earlier try that stopped after this: nothing is left to end there
        const known = await api.get<{ deleted?: boolean }>(`/customers/${customer}`);
        if (known.deleted) return;
        await endPlan(api, orgId, customer);
        await api.delete(`/customers/${customer}`);
      });
      return customer;
    },

    /** What the owner's page shows. */
    async read(orgId: string) {
      const org = await orgOf(orgId);
      const row = await rowOf(orgId);
      const now = new Date();
      return {
        /** A card can be added. */
        ready: stripe !== null,
        /** Choosing now comes with the 30 free days, or what is left of them. */
        freeDays: freeDaysOf(org, now),
        chosen: row ? { plan: row.plan, term: row.term } : null,
        card: row?.paymentMethodId ? { brand: row.cardBrand, last4: row.cardLast4 } : null,
        paying: row?.status === "active" || row?.status === "past_due",
        paymentFailed: row?.status === "past_due" || row?.status === "unpaid",
        /** Only once it is sure that nothing more is taken. */
        cancelled: row?.cancelledAt != null && (row.subscriptionId === null || row.stopsAtEnd),
        /** Stripe does not match what was decided yet: a run stopped halfway. */
        due:
          stripe !== null &&
          row !== undefined &&
          (mayStart(org, row, now) ||
            (row.subscriptionId !== null &&
              (org.reviewStatus !== "approved" ||
                (row.cancelledAt !== null && !row.stopsAtEnd) ||
                (row.status === "trialing" && row.subscribedFor !== keyOf(row))))),
        /** The next payment, or the last day once cancelled. */
        periodEndsAt: row?.periodEndsAt?.toISOString() ?? null,
      };
    },
  };
}
export type Billing = ReturnType<typeof createBilling>;

/** What a subscription was made for, kept on it at Stripe. */
const keyOf = (row: Pick<BillingRow, "plan" | "term">) => `${row.plan}:${row.term}`;

/** The owner chose and gave a card, we approved, and this choice has not started before. */
const mayStart = (org: OrgRow, row: BillingRow, now: Date) =>
  org.reviewStatus === "approved" &&
  row.paymentMethodId !== null &&
  row.cancelledAt === null &&
  row.subscribedFor === null &&
  row.plan !== "multi" &&
  // Told "free days" and there are none (any more): nothing is charged, they choose again
  (!row.freeDays || (org.trialEndsAt !== null && org.trialEndsAt > now));

/** Free days to come: not started yet for a new restaurant, or still running. */
const freeDaysOf = (org: Pick<OrgRow, "plan" | "earlierOrgId" | "trialEndsAt">, now: Date) =>
  org.plan === "new"
    ? org.earlierOrgId === null
    : org.plan === "trial" && org.trialEndsAt !== null && org.trialEndsAt > now;
