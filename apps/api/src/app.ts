// Builds the Fastify app. Kept free of process-level concerns (env loading, listening) so
// tests build the same app with a test database and a capturing mailer.
import { randomUUID } from "node:crypto";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import { secretKey, type Database, type LiveBus } from "@ordorago/db";
import {
  SIGN_IN_CODE_LENGTH,
  SIGN_IN_CODES_PER_WINDOW,
  SIGN_IN_LIMIT_WINDOW_MINUTES,
} from "@ordorago/shared/auth";
import { DEFAULT_LIVE_PREFIX } from "@ordorago/shared/live";
import Fastify, {
  type FastifyReply,
  type FastifyRequest,
  type FastifyServerOptions,
} from "fastify";
import {
  hasZodFastifySchemaValidationErrors,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { z } from "zod";
import { forwardToAuth } from "./auth-forward.ts";
import { createAuth } from "./auth.ts";
import type { Env } from "./env.ts";
import { ApiError } from "./errors.ts";
import { createLive, type LiveOptions } from "./live/index.ts";
import { createMailer, type Mailer } from "./mailer.ts";
import { createOrderQr } from "./order-qr.ts";
import { createBilling } from "./billing.ts";
import { billingRoutes } from "./routes/billing.ts";
import { adminRoutes } from "./routes/admin.ts";
import { branchRoutes } from "./routes/branches.ts";
import { deviceRoutes } from "./routes/devices.ts";
import { invitationRoutes } from "./routes/invitations.ts";
import { staffPinRoutes } from "./routes/staff-pins.ts";
import { tabletCodeRoutes } from "./routes/tablet-codes.ts";
import { orderRoutes } from "./routes/orders.ts";
import { addressGroup, publicRoutes } from "./routes/public.ts";
import { logoRoutes } from "./routes/logos.ts";
import { organizationRoutes } from "./routes/organizations.ts";
import { requireDevice, requireSignIn, requireStaff } from "./session.ts";
import { createCounters, rateLimitStore, type Count } from "./counter.ts";
import { createArrivals } from "./arrivals.ts";
import { createScans } from "./scans.ts";
import { createShortLived } from "./short-lived.ts";
import { createStaffPins } from "./staff-pins.ts";

/** Trimmed and lower-cased, so spelling variants of one address share a limit. */
const normalizeEmail = (email: unknown) => String(email).trim().toLowerCase();

/**
 * Better Auth's answers to a code, in the API's own words. A success never returns the
 * session token in the body: it lives only in the HttpOnly cookie.
 */
export function signInCodeAnswer(status: number, body: unknown) {
  if (status === 200) return { status, body: { status: true } };
  const code = (body as { code?: unknown } | null)?.code;
  if (code === "OTP_EXPIRED") {
    return { status: 400, body: { code: "code_expired", message: "This code has expired." } };
  }
  if (code === "TOO_MANY_ATTEMPTS") {
    return {
      status: 400,
      body: { code: "code_attempts", message: "Too many wrong tries. Ask for a new code." },
    };
  }
  if (code === "INVALID_OTP") {
    return { status: 400, body: { code: "code_invalid", message: "This code is not right." } };
  }
  return undefined;
}

export async function buildApp(options: {
  env: Env;
  db: Database;
  logger: NonNullable<FastifyServerOptions["logger"]>;
  /** Carries live updates between the servers. */
  bus: LiveBus;
  live?: Partial<LiveOptions>;
  mailer?: Mailer;
  /** New customer orders per branch per minute (decision 39); tests raise it. */
  newOrdersPerMinute?: number;
  /** New staff PINs one person may add per 10 minutes; tests raise it. */
  pinsPerWindow?: number;
  /** Wrong tablet codes per hour, from everywhere together; tests lower it. */
  wrongTabletCodesPerHour?: number;
}) {
  const { env, db } = options;
  const hops = env.TRUST_PROXY;
  const app = Fastify({
    logger: options.logger,
    // Trust only the configured number of proxy hops when reading the client IP
    trustProxy: hops === false ? false : (_address: string, hop: number) => hop < hops,
    genReqId: () => randomUUID(),
    // Never accept a client-chosen request id
    requestIdHeader: false,
    bodyLimit: 64 * 1024,
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  // JSON only: text/plain is what a cross-site HTML form can send without a CORS preflight
  app.removeContentTypeParser("text/plain");

  const mailer = options.mailer ?? createMailer(env, app.log);
  const livePrefix = options.live?.prefix ?? DEFAULT_LIVE_PREFIX;
  const auth = createAuth({ env, db, mailer });
  const counters = createCounters({ db, secret: env.BETTER_AUTH_SECRET, prefix: livePrefix });

  await app.register(cors, {
    // A list, so the header is sent only when the request comes from the web app
    origin: [env.WEB_URL],
    credentials: true,
    methods: ["GET", "POST", "PATCH", "DELETE"],
  });
  await app.register(rateLimit, {
    max: 120,
    timeWindow: "1 minute",
    // In the database, so a restart or a second API instance hands out no fresh budget
    store: rateLimitStore(counters),
    errorResponseBuilder: (_request, context) =>
      new ApiError(context.statusCode, "rate_limited", "Too many requests. Try again in a minute."),
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      return reply
        .status(error.statusCode)
        .send({ ...error.extra, code: error.code, message: error.message });
    }
    if (hasZodFastifySchemaValidationErrors(error)) {
      const details = error.validation.map((v) => v.instancePath || "body").join(", ");
      return reply.status(400).send({ code: "invalid_request", message: `Invalid: ${details}` });
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      return reply.status(status).send({ code: "invalid_request", message: "Invalid request." });
    }
    request.log.error({ err: error }, "unhandled error");
    return reply
      .status(500)
      .send({ code: "internal_error", message: "Something went wrong. Please try again." });
  });

  app.setNotFoundHandler((_request, reply) =>
    reply.status(404).send({ code: "not_found", message: "Not found." }),
  );

  // Unlimited: the outside alarm asks often, and an answer costs nothing
  app.get("/health", { config: { rateLimit: false } }, async () => ({ status: "ok" }));

  // Better Auth serves only the endpoints the product uses. Everything else it offers
  // (update-user, list-sessions, revoke-sessions, the one-step verify URL, …) is 404.
  // Build URLs from our configured origin, never from the client's Host header.
  const toAuth = (request: FastifyRequest, reply: FastifyReply) =>
    forwardToAuth({
      auth,
      request,
      reply,
      url: new URL(request.url, env.BETTER_AUTH_URL),
      method: request.method === "POST" ? "POST" : "GET",
      body: request.body,
    });

  // Sign-in by a code sent by email. Our own two routes take only what they need and pass
  // Better Auth a fixed body: no type other than "sign-in", no name or image, no redirect.
  // Limits per address sit on top of Better Auth's 5 per minute per IP (in memory: per
  // instance, a second line of defence only).
  const emailBody = z.object({ email: z.string().trim().min(3).max(254) }).strict();
  const codeBody = z
    .object({
      email: z.string().trim().min(3).max(254),
      code: z.string().regex(new RegExp(`^\\d{${SIGN_IN_CODE_LENGTH}}$`)),
    })
    .strict();
  const addressOf = (request: FastifyRequest) =>
    normalizeEmail((request.body as { email: string }).email);
  const limit = (max: number, timeWindow: string, key: (request: FastifyRequest) => string) => ({
    max,
    timeWindow,
    hook: "preHandler" as const,
    keyGenerator: key,
  });
  const authUrl = (path: string) => new URL(path, env.BETTER_AUTH_URL);
  const WRONG_CODES_PER_DAY = 30;
  /** Codes asked for and checked per network address; a team may share one. */
  const SIGN_IN_REQUESTS_PER_MINUTE = 30;
  /** Requests holding a slot of the daily cap, and whether a wrong code used it up. */
  const reserved = new WeakMap<FastifyRequest, { wrong: boolean; count: Count }>();
  const dailyFailuresKey = (request: FastifyRequest) => `sign-in-wrong-codes:${addressOf(request)}`;
  // Only the web app may ask for or send a code. Browsers already need a CORS preflight for
  // these JSON posts; this also stops a signed-in-as-someone-else (login CSRF) attempt from
  // any other client that sets an Origin.
  const webOrigin = new URL(env.WEB_URL).origin;
  const fromWebApp = async (request: FastifyRequest) => {
    if (request.headers.origin !== webOrigin) {
      throw new ApiError(403, "forbidden", "Sign in from the ORDORAGO web app.");
    }
  };
  // Before the limits below, whose keys hold an email the caller makes up: without this, one
  // address could fill the table with counts for emails that don't exist
  const signInPerAddress = async (request: FastifyRequest) => {
    const key = `sign-in-from:${addressGroup(request.ip)}`;
    if (
      (await counters.upTo(key, 60_000, SIGN_IN_REQUESTS_PER_MINUTE)).hits >
      SIGN_IN_REQUESTS_PER_MINUTE
    ) {
      throw new ApiError(429, "rate_limited", "Too many requests. Try again in a minute.");
    }
  };
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    "/v1/auth/sign-in/send-code",
    {
      onRequest: [fromWebApp, signInPerAddress],
      schema: { body: emailBody },
      config: {
        rateLimit: limit(
          SIGN_IN_CODES_PER_WINDOW,
          `${SIGN_IN_LIMIT_WINDOW_MINUTES} minutes`,
          (request) => `sign-in-code:${addressOf(request)}`,
        ),
      },
    },
    (request, reply) =>
      forwardToAuth({
        auth,
        request,
        reply,
        url: authUrl("/v1/auth/email-otp/send-verification-otp"),
        method: "POST",
        body: { email: normalizeEmail(request.body.email), type: "sign-in" },
        rewrite: (status) => (status === 200 ? { status, body: { status: true } } : undefined),
      }),
  );

  // Guessing is capped three ways: 5 tries per code (Better Auth), 10 checks per address
  // and IP per hour, and 30 wrong codes per address per day whatever the IP. Keying the hourly
  // limit on the IP too means someone else's wrong guesses cannot lock the owner out for the
  // hour; the daily cap bounds a slow guess from many IPs to about 1 in 33,000 a day.
  r.post(
    "/v1/auth/sign-in/verify-code",
    {
      onRequest: [fromWebApp, signInPerAddress],
      schema: { body: codeBody },
      config: {
        rateLimit: limit(
          10,
          "1 hour",
          (request) => `sign-in-verify:${addressOf(request)}:${request.ip}`,
        ),
      },
      // After every answer, including the cap's own 429: a slot not used up by a wrong code
      // goes back
      onResponse: async (request: FastifyRequest) => {
        const slot = reserved.get(request);
        if (slot && !slot.wrong) await counters.down(dailyFailuresKey(request), slot.count);
      },
    },
    async (request, reply) => {
      // The plugin applies one limit per request, so the daily cap is a counter of its own.
      // It counts wrong codes only: each check reserves a slot atomically before the code is
      // tried (so parallel requests cannot slip past the cap) and gives it back unless the
      // code was wrong. It is never cleared early, so a sign-in does not reset it. Requests
      // over the hourly limit never get here, so they can't use up the owner's day.
      const key = dailyFailuresKey(request);
      const count = await counters.up(key, 24 * 60 * 60_000);
      reserved.set(request, { wrong: false, count });
      if (count.hits > WRONG_CODES_PER_DAY) {
        throw new ApiError(429, "rate_limited", "Too many wrong codes. Try again tomorrow.");
      }
      await forwardToAuth({
        auth,
        request,
        reply,
        url: authUrl("/v1/auth/sign-in/email-otp"),
        method: "POST",
        body: { email: normalizeEmail(request.body.email), otp: request.body.code },
        rewrite: (status, body) => {
          const answer = signInCodeAnswer(status, body);
          const code = (answer?.body as { code?: string } | undefined)?.code;
          const slot = reserved.get(request);
          if (slot) slot.wrong = code === "code_invalid" || code === "code_attempts";
          return answer;
        },
      });
      return reply;
    },
  );
  app.get("/v1/auth/get-session", toAuth);
  app.post("/v1/auth/sign-out", toAuth);

  app.decorateRequest("caller", null);
  app.decorateRequest("device", null);
  const signedIn = requireSignIn(auth, db, env.WEB_URL);
  // Order routes also accept a shared device's key (Task 17)
  const staff = requireStaff(db, signedIn);
  const live = createLive({
    db,
    bus: options.bus,
    log: app.log,
    options: { prefix: DEFAULT_LIVE_PREFIX, ...options.live },
  });
  // Open streams would otherwise hold the server open; browsers reconnect elsewhere
  // Orders are private and change all the time: nothing on the way may keep an answer
  app.addHook("onSend", async (_request, reply) => {
    if (!reply.hasHeader("cache-control")) reply.header("cache-control", "no-store");
  });
  app.addHook("preClose", async () => live.endStreams());

  const store = createShortLived({ db, prefix: livePrefix });
  const orderQr = createOrderQr({ db, live, store });
  const scans = createScans({ db, live, store });
  const arrivals = createArrivals({ db, live });
  organizationRoutes(app, { db, signedIn, mailer });
  logoRoutes(app, { db, signedIn, apiUrl: env.BETTER_AUTH_URL });
  const billing = createBilling({ env, db, log: app.log });
  billingRoutes(app, {
    db,
    signedIn,
    billing,
    webhookSecret: env.STRIPE_WEBHOOK_SECRET,
  });
  adminRoutes(app, {
    db,
    signedIn,
    mailer,
    webUrl: env.WEB_URL,
    admins: env.ADMIN_EMAILS,
    billing,
  });
  branchRoutes(app, { db, signedIn, orderQr, live, arrivals });
  invitationRoutes(app, { db, signedIn, mailer, webUrl: env.WEB_URL });
  const pins = createStaffPins({
    db,
    counters,
    secret: env.BETTER_AUTH_SECRET,
  });
  staffPinRoutes(app, {
    db,
    signedIn,
    pins,
    ...(options.pinsPerWindow ? { pinsPerWindow: options.pinsPerWindow } : {}),
  });
  deviceRoutes(app, {
    db,
    signedIn,
    device: requireDevice(db),
    live,
    orderQr,
    ...(options.live?.heartbeatMs ? { revokeCheckMs: options.live.heartbeatMs } : {}),
  });
  tabletCodeRoutes(app, {
    db,
    signedIn,
    counters,
    store,
    live,
    fromWebApp,
    ...(options.wrongTabletCodesPerHour ? { wrongPerHour: options.wrongTabletCodesPerHour } : {}),
  });

  orderRoutes(app, {
    db,
    staff,
    live,
    pins,
    orderQr,
    arrivals,
    // Tests check revoked devices at their fast heartbeat; production every 30 s
    ...(options.live?.heartbeatMs ? { revokeCheckMs: options.live.heartbeatMs } : {}),
  });
  publicRoutes(app, {
    db,
    live,
    orderQr,
    scans,
    arrivals,
    pushKey: env.PUSH_ENCRYPTION_KEY ? secretKey(env.PUSH_ENCRYPTION_KEY) : null,
    counters,
    ...(options.newOrdersPerMinute ? { newOrdersPerMinute: options.newOrdersPerMinute } : {}),
  });

  return app;
}
