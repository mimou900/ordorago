// Logger settings. Sign-in tokens travel in URLs (the confirmation page) and stay valid
// until the button is pressed, so they must never reach a log line.
import type { FastifyServerOptions } from "fastify";

/** Replaces the value of any `token` query parameter with [redacted]. */
export const redactUrl = (url: string) => url.replace(/([?&]token=)[^&#]*/gi, "$1[redacted]");

export function loggerOptions(level: string) {
  return {
    level,
    redact: ["req.headers.cookie", "req.headers.authorization", "res.headers['set-cookie']"],
    serializers: {
      // Only what we need to follow a request, with the token stripped from the URL
      req: (request: { method: string; url: string; id: string }) => ({
        id: request.id,
        method: request.method,
        url: redactUrl(request.url),
      }),
    },
  } satisfies FastifyServerOptions["logger"];
}
