// Builds the Fastify app. Kept free of process-level concerns (env loading, listening) so
// tests build the same app with a test database and a capturing mailer.
import { randomUUID } from "node:crypto";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import type { Database } from "@ordorago/db";
import { fromNodeHeaders } from "better-auth/node";
import Fastify, { type FastifyServerOptions } from "fastify";
import {
  hasZodFastifySchemaValidationErrors,
  serializerCompiler,
  validatorCompiler,
} from "fastify-type-provider-zod";
import { CLIENT_IP_HEADER, createAuth } from "./auth.ts";
import type { Env } from "./env.ts";
import { ApiError } from "./errors.ts";
import { createMailer, type Mailer } from "./mailer.ts";
import { branchRoutes } from "./routes/branches.ts";
import { organizationRoutes } from "./routes/organizations.ts";
import { requireSignIn } from "./session.ts";

export async function buildApp(options: {
  env: Env;
  db: Database;
  logger: NonNullable<FastifyServerOptions["logger"]>;
  mailer?: Mailer;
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
      return reply.status(error.statusCode).send({ code: error.code, message: error.message });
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
  // (update-user, list-sessions, revoke-sessions, …) stays unreachable (404).
  const authRoutes = [
    { method: "POST", url: "/v1/auth/sign-in/magic-link" },
    { method: "GET", url: "/v1/auth/magic-link/verify" },
    { method: "GET", url: "/v1/auth/get-session" },
    { method: "POST", url: "/v1/auth/sign-out" },
  ] as const;

  for (const { method, url: path } of authRoutes) {
    app.route({
      method,
      url: path,
      async handler(request, reply) {
        // Build the URL from our configured origin, never from the client's Host header
        const url = new URL(request.url, env.BETTER_AUTH_URL);
        const headers = fromNodeHeaders(request.headers);
        headers.set(CLIENT_IP_HEADER, request.ip);
        let body: string | undefined;
        if (request.body !== undefined) {
          // Fastify has parsed and checked the body; forward exactly that, as JSON
          body = JSON.stringify(request.body);
          headers.set("content-type", "application/json");
          headers.delete("content-length");
        }
        const response = await auth.handler(
          new Request(url, {
            method: request.method,
            headers,
            ...(body === undefined ? {} : { body }),
          }),
        );
        reply.status(response.status);
        response.headers.forEach((value, key) => {
          if (key !== "set-cookie") reply.header(key, value);
        });
        const cookies = response.headers.getSetCookie();
        if (cookies.length > 0) reply.header("set-cookie", cookies);
        return reply.send(response.body ? await response.text() : null);
      },
    });
  }

  app.decorateRequest("caller", null);
  const signedIn = requireSignIn(auth, db);
  organizationRoutes(app, { db, signedIn });
  branchRoutes(app, { db, signedIn });

  return app;
}
