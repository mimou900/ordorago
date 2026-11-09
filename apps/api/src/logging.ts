// Logger settings. Sign-in tokens travel in URLs (the confirmation page) and stay valid
// until the button is pressed, and a customer's order token is in the path of the public
// order endpoints; neither may ever reach a log line.
import type { FastifyServerOptions } from "fastify";

/** Replaces any `token` query parameter, and the order token in public paths, with [redacted]. */
export const redactUrl = (url: string) =>
  url
    .replace(/([?&]token=)[^&#]*/gi, "$1[redacted]")
    .replace(/(\/v1\/public\/orders\/)[^/?#]+/g, "$1[redacted]");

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
