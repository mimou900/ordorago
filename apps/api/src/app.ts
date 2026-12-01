// Builds the Fastify app. Kept free of process-level concerns (env loading, listening) so
// tests build the same app with a test database and a capturing mailer.
import { randomUUID } from "node:crypto";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import { secretKey, type Database } from "@ordorago/db";
import { DEFAULT_LIVE_PREFIX } from "@ordorago/shared/live";
import type { OrdersQueue } from "@ordorago/worker/queue";
import Fastify, {
  type FastifyReply,
  type FastifyRequest,
  type FastifyServerOptions,
} from "fastify";
import {
  hasZodFastifySchemaValidationErrors,
  serializerCompiler,
  validatorCompiler,
} from "fastify-type-provider-zod";
import type { Redis } from "ioredis";
import { forwardToAuth } from "./auth-forward.ts";
import { createAuth } from "./auth.ts";
import type { Env } from "./env.ts";
import { ApiError } from "./errors.ts";
import { createLive, type LiveOptions } from "./live/index.ts";
import { magicLinkConfirmRoutes } from "./magic-link-confirm.ts";
import { createMailer, type Mailer } from "./mailer.ts";
import { branchRoutes } from "./routes/branches.ts";
import { deviceRoutes } from "./routes/devices.ts";
import { invitationRoutes } from "./routes/invitations.ts";
import { staffPinRoutes } from "./routes/staff-pins.ts";
import { orderRoutes } from "./routes/orders.ts";
import { publicRoutes } from "./routes/public.ts";
import { organizationRoutes } from "./routes/organizations.ts";
import { requireDevice, requireSignIn, requireStaff } from "./session.ts";
import { createStaffPins } from "./staff-pins.ts";

/** Trimmed and lower-cased, so spelling variants of one address share a limit. */
const normalizeEmail = (email: unknown) => String(email).trim().toLowerCase();

export async function buildApp(options: {
  env: Env;
  db: Database;
  logger: NonNullable<FastifyServerOptions["logger"]>;
  /** Where READY commits are scheduled (the worker runs them). */
  queue: OrdersQueue;
  /** Publishes live updates; the app opens its own subscriber connection from it. */
  redis: Redis;
  live?: Partial<LiveOptions>;
  mailer?: Mailer;
  /** New customer orders per branch per minute (decision 39); tests raise it. */
  newOrdersPerMinute?: number;
  /** New staff PINs one person may add per 10 minutes; tests raise it. */
  pinsPerWindow?: number;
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
  const auth = createAuth({ env, db, mailer });

  await app.register(cors, {
    // A list, so the header is sent only when the request comes from the web app
    origin: [env.WEB_URL],
    credentials: true,
    methods: ["GET", "POST", "PATCH", "DELETE"],
  });
  await app.register(rateLimit, {
    max: 120,
    timeWindow: "1 minute",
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

  app.get("/health", async () => ({ status: "ok" }));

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

  // Sign-in links: 3 per email address per 15 minutes (this route-level limit replaces the
  // global per-IP one here; @fastify/rate-limit runs one limiter per request), plus Better
  // Auth's own 5 per minute per IP. In memory for now: move to the Redis store when the API
  // runs on more than one instance.
  const emailOf = (request: FastifyRequest) =>
    (request.body as { email?: unknown } | undefined)?.email;
  app.post(
    "/v1/auth/sign-in/magic-link",
    {
      config: {
        rateLimit: {
          max: 3,
          timeWindow: "15 minutes",
          hook: "preHandler",
          keyGenerator: (request) => `magic-link:${normalizeEmail(emailOf(request))}`,
          // A body without an email is refused by Better Auth anyway
          allowList: (request) => typeof emailOf(request) !== "string",
        },
      },
    },
    toAuth,
  );
  app.get("/v1/auth/get-session", toAuth);
  app.post("/v1/auth/sign-out", toAuth);
  magicLinkConfirmRoutes(app, { env, auth });

  app.decorateRequest("caller", null);
  app.decorateRequest("device", null);
  const signedIn = requireSignIn(auth, db, env.WEB_URL);
  // Order routes also accept a shared device's key (Task 17)
  const staff = requireStaff(db, signedIn);
  organizationRoutes(app, { db, signedIn });
  branchRoutes(app, { db, signedIn });
  invitationRoutes(app, { db, signedIn, mailer, webUrl: env.WEB_URL });
  const pins = createStaffPins({
    db,
    redis: options.redis,
    secret: env.BETTER_AUTH_SECRET,
    prefix: options.live?.prefix ?? DEFAULT_LIVE_PREFIX,
  });
  staffPinRoutes(app, {
    db,
    signedIn,
    pins,
    ...(options.pinsPerWindow ? { pinsPerWindow: options.pinsPerWindow } : {}),
  });
  const live = createLive({
    db,
    redis: options.redis,
    log: app.log,
    options: { prefix: DEFAULT_LIVE_PREFIX, ...options.live },
  });
  // Open streams would otherwise hold the server open; browsers reconnect elsewhere
  app.addHook("preClose", async () => live.endStreams());
  app.addHook("onClose", async () => live.close());

  deviceRoutes(app, {
    db,
    signedIn,
    device: requireDevice(db),
    live,
    ...(options.live?.heartbeatMs ? { revokeCheckMs: options.live.heartbeatMs } : {}),
  });

  orderRoutes(app, {
    db,
    staff,
    queue: options.queue,
    live,
    pins,
    // Tests check revoked devices at their fast heartbeat; production every 30 s
    ...(options.live?.heartbeatMs ? { revokeCheckMs: options.live.heartbeatMs } : {}),
  });
  publicRoutes(app, {
    db,
    live,
    pushKey: env.PUSH_ENCRYPTION_KEY ? secretKey(env.PUSH_ENCRYPTION_KEY) : null,
    queue: options.queue,
    redis: options.redis,
    prefix: options.live?.prefix ?? DEFAULT_LIVE_PREFIX,
    ...(options.newOrdersPerMinute ? { newOrdersPerMinute: options.newOrdersPerMinute } : {}),
  });

  return app;
}
