import { fromNodeHeaders } from "better-auth/node";
import type { FastifyReply, FastifyRequest } from "fastify";
import { CLIENT_IP_HEADER, type Auth } from "./auth.ts";

/**
 * Hands a request to Better Auth and copies its response back. The client IP header is set
 * from Fastify's view of the connection (any copy the client sent is overwritten), and a
 * body is forwarded exactly as the JSON Fastify parsed and validated.
 */
export async function forwardToAuth(options: {
  auth: Auth;
  request: FastifyRequest;
  reply: FastifyReply;
  url: URL;
  method: "GET" | "POST";
  body?: unknown;
  /**
   * Replaces Better Auth's JSON answer with ours, e.g. to keep the session token out of a
   * response body or to turn its error codes into the API's. Return undefined to keep it.
   */
  rewrite?: (status: number, body: unknown) => { status: number; body: unknown } | undefined;
}) {
  const { auth, request, reply, url, method, body, rewrite } = options;
  const headers = fromNodeHeaders(request.headers);
  headers.set(CLIENT_IP_HEADER, request.ip);
  headers.delete("content-length");
  let payload: string | undefined;
  if (method === "POST" && body !== undefined) {
    payload = JSON.stringify(body);
    headers.set("content-type", "application/json");
  } else {
    headers.delete("content-type");
  }
  const response = await auth.handler(
    new Request(url, { method, headers, ...(payload === undefined ? {} : { body: payload }) }),
  );
  const text = response.body ? await response.text() : null;
  let parsed: unknown = null;
  if (rewrite && text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }
  const replaced = rewrite?.(response.status, parsed);
  reply.status(replaced?.status ?? response.status);
  response.headers.forEach((value, key) => {
    if (key === "set-cookie") return;
    // A rewritten body has its own length and type
    if (replaced && (key === "content-length" || key === "content-type")) return;
    reply.header(key, value);
  });
  const cookies = response.headers.getSetCookie();
  if (cookies.length > 0) reply.header("set-cookie", cookies);
  return replaced ? reply.send(replaced.body) : reply.send(text);
}
