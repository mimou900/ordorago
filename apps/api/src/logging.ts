// Logger settings. No token may ever reach a log line: a customer's order token is in the
// path of the public order endpoints, invitation tokens are in theirs, and any `token`
// query parameter is redacted too.
import type { FastifyServerOptions } from "fastify";

/**
 * Replaces any `token` query parameter, the order token in public paths and invitation
 * tokens with [redacted].
 */
export const redactUrl = (url: string) =>
  url
    .replace(/([?&]token=)[^&#]*/gi, "$1[redacted]")
    .replace(/(\/v1\/public\/orders\/)[^/?#]+/g, "$1[redacted]")
    // A scan of the printed code (decision 63): its id can confirm an order
    .replace(/(\/v1\/public\/scans\/)[^/?#]+/g, "$1[redacted]")
    // A phone that scanned first (decision 91): its key leads to the order
    .replace(/(\/v1\/public\/arrivals\/)[^/?#]+/g, "$1[redacted]")
    // Invitation links (Task 18c), also inside a sign-in link's callbackURL
    .replace(/(\/v1\/(?:public\/)?invitations\/)[A-Za-z0-9_-]{43}/g, "$1[redacted]")
    .replace(/(%2Finvite%2F|\/invite\/)[A-Za-z0-9_-]{43}/gi, "$1[redacted]");

export function loggerOptions(level: string) {
  return {
    level,
    redact: ["req.headers.cookie", "req.headers.authorization", "res.headers['set-cookie']"],
    serializers: {
      // A failed query's error carries its values (an email address, a phone's alert address):
      // the log gets the query's own error and where it happened, never those
      err: (error: Error) => {
        const cause = error.cause as { code?: string; name?: string } | undefined;
        return {
          type: error.name,
          message:
            "query" in error ? `query failed: ${cause?.code ?? cause?.name ?? ""}` : error.message,
          stack: (error.stack ?? "")
            .split("\n")
            .filter((line) => /^\s+at /.test(line))
            .join("\n"),
        };
      },
      // Only what we need to follow a request, with the token stripped from the URL
      req: (request: { method: string; url: string; id: string }) => ({
        id: request.id,
        method: request.method,
        url: redactUrl(request.url),
      }),
    },
  } satisfies FastifyServerOptions["logger"];
}
