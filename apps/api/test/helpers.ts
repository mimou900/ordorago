import { randomBytes } from "node:crypto";
import { connect, eq, schema, type Database, type LiveBus } from "@ordorago/db";
import { branchCreateSchema } from "@ordorago/shared/schemas";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { inject } from "vitest";
import { buildApp } from "../src/app.ts";
import type { LiveOptions } from "../src/live/index.ts";
import { parseEnv } from "../src/env.ts";
import type {
  EmailLocale,
  FixEmail,
  InvitationEmail,
  Mailer,
  ReviewDecisionEmail,
  ReviewRequestEmail,
} from "../src/mailer.ts";

export const WEB_URL = "http://localhost:3000";
export const API_URL = "http://localhost:4000";

export interface SentEmail {
  to: string;
  code: string;
  locale: EmailLocale;
  validMinutes: number;
}

let ipCounter = 0;
/** A fresh client IP per call, so each test starts with its own rate-limit budget. */
export const freshIp = () => `10.0.${Math.floor(++ipCounter / 250)}.${(ipCounter % 250) + 1}`;

export interface TestContext {
  app: FastifyInstance;
  db: Database;
  sent: SentEmail[];
  /** Invitation emails the app sent (Task 18c). */
  invitationsSent: InvitationEmail[];
  /** Review emails (decision 49): requests to ORDORAGO and decisions to owners. */
  reviewRequests: ReviewRequestEmail[];
  reviewDecisions: ReviewDecisionEmail[];
  fixRequests: FixEmail[];
  /** The recording mailer the app uses, for code that sends email outside a request. */
  mailer: Mailer;
  /** A job the app added for the worker, by its key. */
  job(key: string): Promise<typeof schema.jobs.$inferSelect | undefined>;
  /** Publishes as the worker would. */
  bus: LiveBus;
  prefix: string;
  close(): Promise<void>;
}

export async function buildTestApp(
  options: {
    env?: Record<string, string>;
    /** Another app's prefix, to act as that app after a restart. */
    prefix?: string;
    live?: Omit<Partial<LiveOptions>, "prefix">;
    /** The per-branch cap on new customer orders; high by default, tested on its own. */
    newOrdersPerMinute?: number;
    /** New staff PINs per person per 10 minutes; high by default, tested on its own. */
    pinsPerWindow?: number;
    wrongTabletCodesPerHour?: number;
  } = {},
): Promise<TestContext> {
  const env = parseEnv({
    ...options.env,
    NODE_ENV: "test",
    DATABASE_URL: inject("databaseUrl"),
    BETTER_AUTH_SECRET: "test-secret-that-is-long-enough-for-better-auth",
    BETTER_AUTH_URL: API_URL,
    WEB_URL,
  });
  const { db, live: bus, close } = connect(env.DATABASE_URL);
  // Each test app has its own key prefix, so parallel test files never share live updates
  const prefix = options.prefix ?? `test-${randomBytes(6).toString("hex")}`;
  const sent: SentEmail[] = [];
  const invitationsSent: InvitationEmail[] = [];
  const reviewRequests: ReviewRequestEmail[] = [];
  const reviewDecisions: ReviewDecisionEmail[] = [];
  const fixRequests: FixEmail[] = [];
  const mailer: Mailer = {
    async sendFixRequest(email) {
      fixRequests.push(email);
    },
    async sendSignInCode(email) {
      sent.push(email);
    },
    async sendInvitation(invitation) {
      invitationsSent.push(invitation);
    },
    async sendReviewRequest(request) {
      reviewRequests.push(request);
    },
    async sendReviewDecision(decision) {
      reviewDecisions.push(decision);
    },
  };
  const app = await buildApp({
    env,
    db,
    logger: false,
    bus,
    newOrdersPerMinute: options.newOrdersPerMinute ?? 10_000,
    pinsPerWindow: options.pinsPerWindow ?? 10_000,
    wrongTabletCodesPerHour: options.wrongTabletCodesPerHour ?? 10_000,
    // The same prefix for live channels: tests publish as the worker would
    live: { ...options.live, prefix },
    mailer,
  });
  return {
    app,
    db,
    sent,
    invitationsSent,
    reviewRequests,
    fixRequests,
    reviewDecisions,
    mailer,
    job: async (key) => (await db.select().from(schema.jobs).where(eq(schema.jobs.key, key)))[0],
    bus,
    prefix,
    async close() {
      await app.close();
      await close();
    },
  };
}

/** Asks for a sign-in code; returns the inject() response and the emailed code (if any). */
export async function requestCode(
  ctx: TestContext,
  email: string,
  options: { ip?: string; headers?: Record<string, string> } = {},
): Promise<{ res: LightMyRequestResponse; code: string | undefined }> {
  const before = ctx.sent.length;
  const res = await ctx.app.inject({
    method: "POST",
    url: "/v1/auth/sign-in/send-code",
    remoteAddress: options.ip ?? freshIp(),
    headers: { origin: WEB_URL, "content-type": "application/json", ...options.headers },
    payload: { email },
  });
  return { res, code: ctx.sent.slice(before).at(-1)?.code };
}

/** Sends a code back, as the web app's code screen does. */
export function verifyCode(
  ctx: TestContext,
  email: string,
  code: string,
  options: { ip?: string; headers?: Record<string, string> } = {},
): Promise<LightMyRequestResponse> {
  return ctx.app.inject({
    method: "POST",
    url: "/v1/auth/sign-in/verify-code",
    remoteAddress: options.ip ?? freshIp(),
    headers: { origin: WEB_URL, "content-type": "application/json", ...options.headers },
    payload: { email, code },
  });
}

/** The session cookie from a successful sign-in, ready for a Cookie header. */
export function sessionCookie(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers["set-cookie"];
  const list = (Array.isArray(raw) ? raw : [raw]).filter((c): c is string => typeof c === "string");
  const session = list.find((c) => c.includes("session_token="));
  if (!session) throw new Error(`no session cookie in ${JSON.stringify(list)}`);
  return session.split(";")[0] as string;
}

/** Full sign-in: ask for a code and send it back; return the cookie and user id. */
export async function signIn(ctx: TestContext, email: string) {
  const { code } = await requestCode(ctx, email);
  if (!code) throw new Error("no sign-in code was sent");
  const cookie = sessionCookie(await verifyCode(ctx, email, code));
  const me = await ctx.app.inject({
    method: "GET",
    url: "/v1/auth/get-session",
    headers: { cookie },
    remoteAddress: freshIp(),
  });
  const userId = (me.json() as { user: { id: string } }).user.id;
  return { cookie, userId };
}

/** The details a new restaurant sends with its name and country (decision 49). */
export const BUSINESS = {
  address: "Pilies g. 12, Vilnius",
  websiteUrl: "https://maps.app.goo.gl/kepykla",
  phone: "+370 612 34567",
} as const;

/** A location as sign-up makes it (decision 88): there before the approval, without a QR code. */
export async function addBranch(ctx: { db: Database }, orgId: string): Promise<string> {
  const branch = branchCreateSchema.parse({
    name: "Vilnius",
    slug: `vilnius-${randomBytes(6).toString("hex")}`,
    timezone: "Europe/Vilnius",
    defaultLocale: "lt",
    pickupText: "Prie prekystalio",
    settings: { languages: ["lt", "en"] },
  });
  const [row] = await ctx.db
    .insert(schema.branches)
    .values({ ...branch, orgId })
    .returning();
  return (row as { id: string }).id;
}

/** Approves a restaurant the way ORDORAGO's review does, without the emails. */
export async function approveOrg(ctx: { db: Database }, orgId: string) {
  await ctx.db
    .update(schema.organizations)
    .set({ reviewStatus: "approved", reviewedAt: new Date() })
    .where(eq(schema.organizations.id, orgId));
}

export type { Database, FastifyInstance };
