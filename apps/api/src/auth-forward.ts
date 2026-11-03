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
}) {
  const { auth, request, reply, url, method, body } = options;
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
  reply.status(response.status);
  response.headers.forEach((value, key) => {
    if (key !== "set-cookie") reply.header(key, value);
  });
  const cookies = response.headers.getSetCookie();
  if (cookies.length > 0) reply.header("set-cookie", cookies);
  return reply.send(response.body ? await response.text() : null);
}
