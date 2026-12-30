// Database schema (docs/blueprint.md §3). Change it only through drizzle-kit:
// edit this file, run `pnpm --filter @ordorago/db db:generate`, commit the migration.
import { ORDER_STATUSES } from "@ordorago/shared/orders";
import type { FoodKind, Tint } from "@ordorago/shared/looks";
import type { PaidPlan, Plan, Term } from "@ordorago/shared/plan";
import type { BranchSettings, FixField } from "@ordorago/shared/schemas";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

// Every table has row level security on and no policy: only the owner of the tables, which is how
// our servers connect, can read or write them. Supabase also offers each database over a public
// web address; this keeps it empty-handed even if that were ever switched on.
const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();
const at = (name: string) => timestamp(name, { withTimezone: true });

// ---------------------------------------------------------------- Better Auth (core schema)
// Table and column names follow Better Auth's defaults so its Drizzle adapter maps them
// directly. Staff and owners only: customers never have accounts.

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  /** Interface language chosen by the staff member (decision: staff pick their own). */
  locale: text("locale"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}).enableRLS();

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: at("expires_at").notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("session_user_id_idx").on(t.userId)],
).enableRLS();

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: at("access_token_expires_at"),
    refreshTokenExpiresAt: at("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("account_user_id_idx").on(t.userId)],
).enableRLS();

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: at("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
).enableRLS();

// ---------------------------------------------------------------- organizations and branches

/**
 * A new restaurant waits as "pending" until ORDORAGO has checked it is real (decision 49).
 * Until "approved" it cannot set up tablets or take orders.
 */
export const reviewStatus = pgEnum("review_status", ["pending", "approved", "rejected"]);

export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  country: char("country", { length: 2 }).notNull(),
  /** Values and meaning in packages/shared/src/plan.ts. "pilot": from before the plans. */
  plan: text("plan").$type<Plan>().notNull().default("pilot"),
  /** The 30 free days (decision 64) start when ORDORAGO approves; one trial per restaurant. */
  trialEndsAt: at("trial_ends_at"),
  /** An earlier account of the same restaurant (company number or address) had its free days. */
  earlierOrgId: uuid("earlier_org_id").references((): AnyPgColumn => organizations.id, {
    onDelete: "set null",
  }),
  /** They said the restaurant has a new owner: we look at it when we check them. */
  newOwnerAt: at("new_owner_at"),
  stripeCustomerId: text("stripe_customer_id"),
  // Business details sent at onboarding, used only to check the restaurant is real. Never
  // shown to customers. Business data, not customer data (rule 4 is about customers).
  address: text("address"),
  /** The restaurant's website or a Google Maps link: https only. */
  websiteUrl: text("website_url"),
  phone: text("phone"),
  /** VAT or company number, if the owner gave one. */
  companyNumber: text("company_number"),
  /**
   * What they cook, and with "other" the dish they typed and the colour they picked
   * (decision 62; values in packages/shared/src/looks.ts). Null until chosen.
   */
  foodKind: text("food_kind").$type<FoodKind>(),
  /** The other foods they sell (decision 70). Empty for one, and for everybody of before. */
  moreFoods: text("more_foods").array().$type<FoodKind[]>().notNull().default([]),
  dish: text("dish"),
  tint: text("tint").$type<Tint>(),
  reviewStatus: reviewStatus("review_status").notNull().default("pending"),
  submittedAt: at("submitted_at"),
  reviewedAt: at("reviewed_at"),
  /** What we asked the owner to correct before we decide (decision 65); empty when nothing. */
  fixAsked: text("fix_asked")
    .array()
    .$type<FixField[]>()
    .notNull()
    .default(sql`'{}'::text[]`),
  /** We paused an approved restaurant: no new orders; orders already open can be finished. */
  pausedAt: at("paused_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}).enableRLS();

/**
 * The paid plan an owner chose and what Stripe says about it (decisions 65 and 71). The card
 * itself never reaches us: Stripe keeps it, we keep its brand and last four digits.
 */
export const billing = pgTable("billing", {
  orgId: uuid("org_id")
    .primaryKey()
    .references(() => organizations.id, { onDelete: "cascade" }),
  /** What the owner agreed to pay for, as shown on the plans page. */
  plan: text("plan").$type<PaidPlan>().notNull(),
  term: text("term").$type<Term>().notNull(),
  chosenAt: at("chosen_at").notNull(),
  /** The page promised the 30 free days: without them nothing may be charged. */
  freeDays: boolean("free_days").notNull(),
  /** Stripe's id of the saved card; null until it is added. */
  paymentMethodId: text("payment_method_id"),
  cardBrand: text("card_brand"),
  cardLast4: text("card_last4"),
  subscriptionId: text("subscription_id").unique(),
  /** What this choice started at Stripe. Null until it has: a choice starts once. */
  subscribedFor: text("subscribed_for"),
  /** Stripe's own word: trialing, active, past_due, canceled, unpaid… */
  status: text("status"),
  /** When the next payment is taken, or when it stops if cancelled. */
  periodEndsAt: at("period_ends_at"),
  /** The owner cancelled. Stripe may not know yet: stops_at_end says it does. */
  cancelledAt: at("cancelled_at"),
  /** Stripe confirmed that a paid plan ends with the time already paid. */
  stopsAtEnd: boolean("stops_at_end").notNull().default(false),
  /** Somebody is talking to Stripe about this restaurant until then: one at a time. */
  leaseUntil: at("lease_until"),
  leaseId: text("lease_id"),
  updatedAt: updatedAt(),
}).enableRLS();

/** The restaurant's own logo (decision 73): one small PNG, checked before it is kept. */
export const logos = pgTable("logos", {
  orgId: uuid("org_id")
    .primaryKey()
    .references(() => organizations.id, { onDelete: "cascade" }),
  /** New for every picture: it is the picture's public address. */
  id: uuid("id").notNull().unique(),
  url: text("url").notNull(),
  png: bytea("png").notNull(),
  updatedAt: updatedAt(),
}).enableRLS();

/** Stripe sends an event again when in doubt: each id is handled once (decision 65). */
export const stripeEvents = pgTable("stripe_events", {
  id: text("id").primaryKey(),
  handledAt: at("handled_at").notNull().defaultNow(),
}).enableRLS();

export const branches = pgTable(
  "branches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    /** Public, used in /v1/public/branches/{slug}: unique across all organizations. */
    slug: text("slug").notNull().unique(),
    timezone: text("timezone").notNull(),
    defaultLocale: text("default_locale").notNull(),
    pickupText: text("pickup_text").notNull(),
    logoUrl: text("logo_url"),
    /**
     * Public links shown to customers after they collect an order (docs/design/review-links.html).
     * Checked by packages/shared/src/links.ts: https only, each on its own site. Null when not set.
     */
    reviewUrl: text("review_url"),
    instagramUrl: text("instagram_url"),
    facebookUrl: text("facebook_url"),
    tiktokUrl: text("tiktok_url"),
    websiteUrl: text("website_url"),
    settings: jsonb("settings").$type<BranchSettings>().notNull(),
    // The setup guide on /owner (decision 50): steps the data can't show by itself
    /** When the owner said the QR stand is printed and on the counter. */
    standPrintedAt: at("stand_printed_at"),
    /** When the owner said "We're live": the guide makes way for the usual home. */
    liveAt: at("live_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("branches_org_id_idx").on(t.orgId)],
).enableRLS();

export const membershipRole = pgEnum("membership_role", ["owner", "manager", "staff"]);

export const memberships = pgTable(
  "memberships",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    role: membershipRole("role").notNull(),
    /** Branches a manager or staff member may act on. Owners act on every branch. */
    branchIds: uuid("branch_ids")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.orgId] })],
).enableRLS();

/**
 * An owner's invitation for someone to manage one branch (Task 18c). The link carries a
 * random token; only its SHA-256 is stored. It works once, for 7 days, and only for the
 * invited address. Never deleted: accepted or cancelled ones stay as the record.
 */
export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    /** Trimmed and lower-cased. */
    email: text("email").notNull(),
    role: membershipRole("role").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    invitedByUserId: text("invited_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    expiresAt: at("expires_at").notNull(),
    acceptedAt: at("accepted_at"),
    acceptedByUserId: text("accepted_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    cancelledAt: at("cancelled_at"),
  },
  (t) => [
    index("invitations_branch_id_idx").on(t.branchId),
    index("invitations_org_created_idx").on(t.orgId, t.createdAt),
  ],
).enableRLS();

// ---------------------------------------------------------------- shared devices

export const deviceMode = pgEnum("device_mode", ["queue", "counter", "order_qr"]);

/**
 * A shared tablet or screen, set up once by an owner or manager (Task 17). It acts with its
 * own key on one branch only; staff need no accounts. Only a hash of the key is stored.
 * Never deleted (order history names the device): revoked instead.
 */
export const devices = pgTable(
  "devices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    mode: deviceMode("mode").notNull(),
    /** SHA-256 of the device key, hex. The key itself is shown to the tablet once. */
    keyHash: text("key_hash").notNull().unique(),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    lastSeenAt: at("last_seen_at"),
    revokedAt: at("revoked_at"),
  },
  (t) => [index("devices_branch_id_idx").on(t.branchId)],
).enableRLS();

/**
 * A staff member's 4-digit PIN for one branch (Task 17b): it unlocks cancelling on a shared
 * tablet and names the person in the history. No account, no email. The PIN is stored as a
 * keyed hash (HMAC under a server secret), so a copy of the database alone cannot recover
 * it, and two people in one branch can't share a PIN. Never deleted: removed instead.
 */
export const staffPins = pgTable(
  "staff_pins",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    displayName: text("display_name").notNull(),
    pinHash: text("pin_hash").notNull(),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    removedAt: at("removed_at"),
  },
  (t) => [
    // One active PIN per value per branch: a PIN alone says who is acting
    uniqueIndex("staff_pins_active_uq")
      .on(t.branchId, t.pinHash)
      .where(sql`${t.removedAt} is null`),
  ],
).enableRLS();

// ---------------------------------------------------------------- orders

export const orderStatus = pgEnum("order_status", ORDER_STATUSES);
export const orderSource = pgEnum("order_source", ["customer", "staff", "pos"]);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    /** Canonical form from parseOrderNumber, e.g. "034" or "A034". */
    number: text("number").notNull(),
    /** The branch-local day the number belongs to; numbers recycle daily. */
    serviceDate: date("service_date").notNull(),
    source: orderSource("source").notNull(),
    status: orderStatus("status").notNull().default("WAITING"),
    /** Random 128-bit value, the customer's only credential for this order. */
    publicToken: text("public_token").notNull().unique(),
    createdAt: createdAt(),
    /** READY tapped, waiting out the 3 s undo window. The order stays WAITING meanwhile. */
    readyPendingUntil: at("ready_pending_until"),
    readyAt: at("ready_at"),
    acknowledgedAt: at("acknowledged_at"),
    collectedAt: at("collected_at"),
    cancelledAt: at("cancelled_at"),
    /** COLLECTED, CANCELLED or EXPIRED; the 24 h data cleanup counts from here. */
    closedAt: at("closed_at"),
    /** Times READY has committed; each commit starts a new alert cycle (recall, Blueprint §6). */
    readyCycle: integer("ready_cycle").notNull().default(0),
    /** "Not ready yet": set by a recall, cleared by the next READY. */
    recalledAt: at("recalled_at"),
    /** One printed code (decision 63): a phone opened this order with it. */
    scannedAt: at("scanned_at"),
    /** Staff added the next order before anybody scanned this one. */
    skippedAt: at("skipped_at"),
    /** A customer said it is theirs, or typed its number: counts once for the plan (decision 64). */
    confirmedAt: at("confirmed_at"),
    posExternalId: text("pos_external_id"),
    /**
     * The customer's private 1-5 star rating after collecting (docs/design/review-links.html),
     * for the owner only. Anonymous; phones following a shared order share it (last one wins).
     */
    rating: smallint("rating"),
    ratedAt: at("rated_at"),
  },
  (t) => [
    check("orders_rating_range", sql`${t.rating} is null or ${t.rating} between 1 and 5`),
    // One open order per number per service day: every phone typing it shares it.
    uniqueIndex("orders_active_number_uq")
      .on(t.branchId, t.number, t.serviceDate)
      .where(sql`${t.status} in ('WAITING', 'READY')`),
    index("orders_branch_status_idx").on(t.branchId, t.status),
    // Today's orders on the owner's home
    index("orders_branch_day_idx").on(t.branchId, t.serviceDate),
    index("orders_closed_at_idx").on(t.closedAt),
  ],
).enableRLS();

/**
 * Phones that scanned first and wait for the counter to accept them (decision 91). Not orders:
 * a scan nobody accepts never becomes one. Deleted a day later by the worker.
 */
export const arrivals = pgTable(
  "arrivals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    serviceDate: date("service_date").notNull(),
    /** What the phone shows and the counter taps. */
    number: text("number").notNull(),
    /** Random, known only to the phone: 128 bits, or a scan id for the iPhone app. Null: no phone. */
    key: text("key").unique(),
    /** Keyed hash of the address, gone once accepted or closed: how many places one address holds. */
    address: text("address"),
    createdAt: createdAt(),
    /** The phone's page last asked: one that was closed leaves the staff screen by itself. */
    seenAt: at("seen_at").notNull().defaultNow(),
    /** Somebody touched the page, so the browser lets it ring. */
    ringsAt: at("rings_at"),
    /** The order it became. An undo takes it away again. */
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "restrict" }),
    acceptedAt: at("accepted_at"),
    /** Gone too long: its number is free again. */
    closedAt: at("closed_at"),
  },
  (t) => [
    // One waiting phone per number, so the counter never sees 43 twice
    uniqueIndex("arrivals_waiting_number_uq")
      .on(t.branchId, t.number, t.serviceDate)
      .where(sql`${t.orderId} is null and ${t.closedAt} is null`),
    index("arrivals_branch_day_idx").on(t.branchId, t.serviceDate),
    index("arrivals_order_id_idx").on(t.orderId),
    index("arrivals_created_at_idx").on(t.createdAt),
  ],
).enableRLS();

export const actorKind = pgEnum("actor_kind", ["staff", "customer", "pos", "system"]);

/** Append-only: a trigger in the migrations rejects UPDATE and DELETE. */
export const orderEvents = pgTable(
  "order_events",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    type: text("type").notNull(),
    actorKind: actorKind("actor_kind").notNull(),
    /** Set when a signed-in staff member acted (actor_kind staff). */
    actorUserId: text("actor_user_id"),
    /** Set when a shared device acted (actor_kind staff, no person named). */
    actorDeviceId: uuid("actor_device_id").references(() => devices.id, {
      onDelete: "restrict",
    }),
    /** Set when a staff PIN unlocked the action on a device (cancelling, Task 17b). */
    actorStaffPinId: uuid("actor_staff_pin_id").references(() => staffPins.id, {
      onDelete: "restrict",
    }),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    createdAt: at("created_at").notNull(),
  },
  (t) => [index("order_events_order_id_idx").on(t.orderId)],
).enableRLS();

/** Written in the same transaction as the order change; read only by the worker. */
export const outbox = pgTable(
  "outbox",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    eventId: bigint("event_id", { mode: "number" })
      .notNull()
      .references(() => orderEvents.id, { onDelete: "restrict" }),
    kind: text("kind").notNull(),
    createdAt: createdAt(),
    processedAt: at("processed_at"),
    attempts: integer("attempts").notNull().default(0),
  },
  (t) => [
    index("outbox_unprocessed_idx")
      .on(t.id)
      .where(sql`${t.processedAt} is null`),
  ],
).enableRLS();

// ---------------------------------------------------------------- reaching customers

export const subscriptionChannel = pgEnum("subscription_channel", [
  "page",
  "webpush",
  "appclip",
  "liveactivity",
  "sms",
  "wallet",
]);

/** One row per way to reach a customer. Endpoint deleted 24 h after the order closes. */
export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    channel: subscriptionChannel("channel").notNull(),
    /** Encrypted by the application before it reaches the database. */
    endpointEncrypted: text("endpoint_encrypted"),
    locale: text("locale").notNull(),
    createdAt: createdAt(),
    revokedAt: at("revoked_at"),
    /**
     * Set when a first push to this subscription was accepted by its push service: proof it
     * is a real browser's. When an order's slots are full, unverified ones make room first.
     * Added 2026-11-16.
     */
    verifiedAt: at("verified_at"),
    /**
     * A keyed, one-way hash of the push endpoint (HMAC under a key derived from
     * PUSH_ENCRYPTION_KEY): lets the API find the same phone across orders without
     * decrypting, so one endpoint can follow only a few open orders. Added 2026-11-16.
     */
    endpointHash: text("endpoint_hash"),
  },
  (t) => [
    index("subscriptions_order_id_idx").on(t.orderId),
    index("subscriptions_endpoint_hash_idx").on(t.endpointHash),
  ],
).enableRLS();

export const notificationKind = pgEnum("notification_kind", [
  "ready",
  "reminder",
  "cancelled",
  // "Small delay": after a recall, only to channels that received that cycle's READY alert
  "correction",
  // The App Clip's order card (Live Activity, Task 20b): a new state, and the card's end.
  // Added 2026-12-13.
  "update",
  "end",
]);
export const notificationStatus = pgEnum("notification_status", [
  "requested",
  "provider_accepted",
  "failed",
]);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    /** Null once the subscription is deleted by the 24 h cleanup; the record stays. */
    subscriptionId: uuid("subscription_id").references(() => subscriptions.id, {
      onDelete: "set null",
    }),
    channel: subscriptionChannel("channel").notNull(),
    kind: notificationKind("kind").notNull(),
    status: notificationStatus("status").notNull().default("requested"),
    providerRef: text("provider_ref"),
    error: text("error"),
    /** The order's READY cycle this alert belongs to; a recall then READY is a new cycle. */
    cycle: integer("cycle").notNull(),
    /** Provider retries within one cycle. */
    attempt: integer("attempt").notNull().default(1),
    /**
     * Which alert of the cycle this is: 0 for the first, then 1, 2, … for each re-alert
     * sent until "I'm coming" (decision 35). Added 2026-11-11.
     */
    seq: integer("seq").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // Idempotency (CLAUDE.md rule 3), per subscription so two phones on one shared order
    // each get their own alert, but a retry or double tap never sends the same one twice.
    uniqueIndex("notifications_idempotency_uq").on(
      t.orderId,
      t.subscriptionId,
      t.channel,
      t.kind,
      t.cycle,
      t.seq,
      t.attempt,
    ),
  ],
).enableRLS();

export const qrKind = pgEnum("qr_kind", ["counter", "receipt"]);

export const qrCodes = pgTable("qr_codes", {
  id: uuid("id").primaryKey().defaultRandom(),
  branchId: uuid("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "restrict" }),
  kind: qrKind("kind").notNull(),
  /** Resolves /r/{short_code} to the branch page. */
  shortCode: text("short_code").notNull().unique(),
  createdAt: createdAt(),
}).enableRLS();

// ---------------------------------------------------------------- work that waits, limits and
// short memories (docs/plans/2026-12-24-supabase.md). No names, phone
// numbers or push addresses go in them. Row-level security is on with no policy: only the
// server's own role, which owns the tables, can read them.

/** The worker's to-do list: READY commits, alerts, repeating clean-ups. */
export const jobs = pgTable(
  "jobs",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    /** Names the work (order, window, alert number): the same job twice adds nothing. */
    key: text("key").notNull().unique(),
    name: text("name").notNull(),
    /** Ids and counters only. */
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    runAt: at("run_at").notNull().defaultNow(),
    /** How often it was started, counting this time. */
    attempts: integer("attempts").notNull().default(0),
    /** Taken by a worker until then; past it (a crash) another worker may take it. */
    lockedUntil: at("locked_until"),
    doneAt: at("done_at"),
    failedAt: at("failed_at"),
    error: text("error"),
    createdAt: createdAt(),
  },
  (t) => [
    index("jobs_open_idx")
      .on(t.runAt)
      .where(sql`${t.doneAt} is null and ${t.failedAt} is null`),
  ],
).enableRLS();

/** How often someone tried something in the current window. */
export const rateLimits = pgTable(
  "rate_limits",
  {
    /** A keyed hash of the route and the caller, never the plain internet address. */
    key: text("key").primaryKey(),
    hits: integer("hits").notNull().default(0),
    resetsAt: at("resets_at").notNull(),
  },
  (t) => [index("rate_limits_resets_at_idx").on(t.resetsAt)],
).enableRLS();

/** Small values that expire by themselves: QR tickets and the order QR screen's state. */
export const shortLived = pgTable(
  "short_lived",
  {
    key: text("key").primaryKey(),
    value: jsonb("value").notNull(),
    /** Goes up with every write, so a write on top of an unseen one can be refused. */
    version: integer("version").notNull().default(1),
    expiresAt: at("expires_at").notNull(),
  },
  (t) => [
    index("short_lived_expires_at_idx").on(t.expiresAt),
    // "Not my number": does another phone still have this order open?
    index("short_lived_order_id_idx").on(sql`(${t.value}->>'orderId')`),
  ],
).enableRLS();
