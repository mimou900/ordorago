import { randomBytes } from "node:crypto";
import { connect, type Database } from "@ordorago/db";
import { createOrdersQueue, type OrdersQueue } from "@ordorago/worker/queue";
import { Redis } from "ioredis";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { inject } from "vitest";
import { buildApp } from "../src/app.ts";
import type { LiveOptions } from "../src/live/index.ts";
import { parseEnv } from "../src/env.ts";
import type { EmailLocale, InvitationEmail } from "../src/mailer.ts";

export const WEB_URL = "http://localhost:3000";
export const API_URL = "http://localhost:4000";

export interface SentEmail {
  to: string;
  url: string;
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
  queue: OrdersQueue;
  redis: Redis;
  prefix: string;
  close(): Promise<void>;
}

export async function buildTestApp(
  options: {
    env?: Record<string, string>;
    live?: Omit<Partial<LiveOptions>, "prefix">;
    /** The per-branch cap on new customer orders; high by default, tested on its own. */
    newOrdersPerMinute?: number;
    /** New staff PINs per person per 10 minutes; high by default, tested on its own. */
    pinsPerWindow?: number;
  } = {},
): Promise<TestContext> {
  const env = parseEnv({
    ...options.env,
    NODE_ENV: "test",
    DATABASE_URL: inject("databaseUrl"),
    REDIS_URL: inject("redisUrl"),
    BETTER_AUTH_SECRET: "test-secret-that-is-long-enough-for-better-auth",
    BETTER_AUTH_URL: API_URL,
    WEB_URL,
  });
  const { db, close } = connect(env.DATABASE_URL);
  // Each test app has its own key prefix, so parallel test files never share jobs
  const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
  const prefix = `test-${randomBytes(6).toString("hex")}`;
  const queue = createOrdersQueue(redis, prefix);
  const sent: SentEmail[] = [];
  const invitationsSent: InvitationEmail[] = [];
  const app = await buildApp({
    env,
    db,
    logger: false,
    queue,
    redis,
    newOrdersPerMinute: options.newOrdersPerMinute ?? 10_000,
    pinsPerWindow: options.pinsPerWindow ?? 10_000,
    // The same prefix for live channels: tests publish as the worker would
    live: { ...options.live, prefix },
    mailer: {
      async sendMagicLink(email) {
        sent.push(email);
      },
      async sendInvitation(invitation) {
        invitationsSent.push(invitation);
      },
    },
  });
  return {
    app,
    db,
    sent,
    invitationsSent,
    queue,
    redis,
    prefix,
    async close() {
      await app.close();
      await queue.obliterate({ force: true });
      await queue.close();
      redis.disconnect();
      await close();
    },
  };
}

/** Requests a magic link, returns the inject() response and the emailed URL (if any). */
export async function requestLink(
  ctx: TestContext,
  email: string,
  options: { ip?: string; callbackURL?: string; headers?: Record<string, string> } = {},
): Promise<{ res: LightMyRequestResponse; link: string | undefined }> {
  const before = ctx.sent.length;
  const res = await ctx.app.inject({
    method: "POST",
    url: "/v1/auth/sign-in/magic-link",
    remoteAddress: options.ip ?? freshIp(),
    headers: { origin: WEB_URL, "content-type": "application/json", ...options.headers },
    payload: { email, callbackURL: options.callbackURL ?? `${WEB_URL}/owner` },
  });
  return { res, link: ctx.sent.slice(before).at(-1)?.url };
}

/**
 * Opens a magic link the way a browser or an email scanner does (GET). This only shows
 * the confirmation page; it must never sign anyone in.
 */
export function openLink(
  ctx: TestContext,
  link: string,
  options: { method?: "GET" | "HEAD"; headers?: Record<string, string> } = {},
): Promise<LightMyRequestResponse> {
  const url = new URL(link);
  return ctx.app.inject({
    method: options.method ?? "GET",
    url: url.pathname + url.search,
    remoteAddress: freshIp(),
    ...(options.headers ? { headers: options.headers } : {}),
  });
}

/** The hidden fields of the confirmation page's form. */
export function formFields(html: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const m of html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"/g)) {
    fields[m[1] as string] = (m[2] as string).replaceAll("&amp;", "&");
  }
  return fields;
}

/** Presses the confirmation page's button: the POST that actually uses the token. */
export function pressSignIn(
  ctx: TestContext,
  fields: Record<string, string>,
  origin: string | null = API_URL,
): Promise<LightMyRequestResponse> {
  return ctx.app.inject({
    method: "POST",
    url: "/v1/auth/magic-link/confirm",
    remoteAddress: freshIp(),
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      ...(origin === null ? {} : { origin }),
    },
    payload: new URLSearchParams(fields).toString(),
  });
}

/** GET the link, then press the button. Returns the POST response. */
export async function confirmLink(ctx: TestContext, link: string) {
  const page = await openLink(ctx, link);
  return pressSignIn(ctx, formFields(page.body));
}

/** The session cookie from a successful sign-in, ready for a Cookie header. */
export function sessionCookie(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers["set-cookie"];
  const list = (Array.isArray(raw) ? raw : [raw]).filter((c): c is string => typeof c === "string");
  const session = list.find((c) => c.includes("session_token="));
  if (!session) throw new Error(`no session cookie in ${JSON.stringify(list)}`);
  return session.split(";")[0] as string;
}

/** Full sign-in: request a link, open it, press the button; return the cookie and user id. */
export async function signIn(ctx: TestContext, email: string) {
  const { link } = await requestLink(ctx, email);
  if (!link) throw new Error("no magic link was sent");
  const cookie = sessionCookie(await confirmLink(ctx, link));
  const me = await ctx.app.inject({
    method: "GET",
    url: "/v1/auth/get-session",
    headers: { cookie },
    remoteAddress: freshIp(),
  });
  const userId = (me.json() as { user: { id: string } }).user.id;
  return { cookie, userId };
}

export type { Database, FastifyInstance };
