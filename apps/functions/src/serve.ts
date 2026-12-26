// Lets a Fastify app answer the web-standard requests an Edge Function gets, live streams
// included. Only our own front door (the Vercel project behind the API's address) may call: it
// sends a secret with every request and says which internet address the visitor has. Without
// the check anyone could call the function's public address directly and make that up.
import type { HandOver } from "@ordorago/api/sse";
import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import type { PassThrough } from "node:stream";
import { sameSecret } from "./edge.ts";

export const PROXY_HEADER = "x-ordorago-proxy";

/** Set by the servers in between, or meant for them: the app never sees these. */
const NOT_PASSED_ON = /^(x-ordorago-|x-forwarded-|x-vercel-|cf-|sb-|connection$|content-length$)/;

const refuse = (status: number, code: string, message: string) =>
  Response.json({ code, message }, { status });
const notFound = () => refuse(404, "not_found", "Not found.");

/** Names one request inside this copy, to find its live stream. Visitors can't send it. */
const REQUEST_HEADER = "x-ordorago-request";

const METHODS = new Set(["GET", "HEAD", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"]);

/**
 * More than any of the app's own limits (Stripe's messages: 512 KB). The app checks each path's
 * own limit, but only after all of it is in memory, which one copy shares with every live stream.
 */
const MAX_BODY = 640 * 1024;

/** The body, or null when it is too big: then the rest is never read. */
async function readBody(request: Request): Promise<Buffer | null> {
  if (Number(request.headers.get("content-length")) > MAX_BODY) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.length;
    if (size > MAX_BODY) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

type Opened = (response: Response) => void;

/** Where the app's live streams come out. One per app; the handler and the app share it. */
export function createStreams() {
  const waiting = new Map<string, Opened>();
  const handOver: HandOver = (request, headers, body) => {
    const opened = waiting.get(String(request.headers[REQUEST_HEADER]));
    if (opened) opened(new Response(webStream(body), { headers }));
    else body.destroy();
  };
  return { waiting, handOver };
}

function webStream(body: PassThrough) {
  let over = false;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      body.on("data", (chunk: Buffer) => {
        if (!over) controller.enqueue(new Uint8Array(chunk));
      });
      const end = () => {
        if (over) return;
        over = true;
        controller.close();
      };
      body.on("end", end);
      body.on("close", end);
      body.on("error", end);
    },
    // The page went away: the app closes its side and stops watching the branch
    cancel() {
      over = true;
      body.destroy();
    },
  });
}

export function createHandler(
  app: FastifyInstance,
  options: {
    proxySecret: string;
    basePath: string;
    streams: ReturnType<typeof createStreams>;
  },
) {
  const { waiting } = options.streams;
  return async function handle(request: Request): Promise<Response> {
    const { headers } = request;
    // Vercel sets this one itself, whatever the visitor sent. Not x-forwarded-for: Supabase
    // writes that again, with Vercel's own address, and all visitors would share one limit.
    const visitor = headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
    if (!visitor || !sameSecret(headers.get(PROXY_HEADER), options.proxySecret)) return notFound();

    if (!METHODS.has(request.method)) return refuse(405, "not_allowed", "Not allowed.");
    const url = new URL(request.url);
    if (!url.pathname.startsWith(`${options.basePath}/`)) return notFound();
    // Asks Supabase for the function in Frankfurt; not the app's business
    url.searchParams.delete("forceFunctionRegion");
    const query = url.searchParams.size > 0 ? url.search : "";

    const passed = Object.fromEntries([...headers].filter(([name]) => !NOT_PASSED_ON.test(name)));
    let body: Buffer | null;
    try {
      body = await readBody(request);
    } catch {
      // The phone lost its connection while it was sending
      return refuse(400, "bad_request", "The request did not arrive whole.");
    }
    if (!body) return refuse(413, "too_large", "That is too large.");
    const id = randomUUID();
    const stream = new Promise<Response>((opened) => waiting.set(id, opened));
    const answered = app.inject({
      method: request.method as "GET",
      url: url.pathname.slice(options.basePath.length) + query,
      headers: { ...passed, [REQUEST_HEADER]: id },
      remoteAddress: visitor,
      ...(body.length ? { payload: body } : {}),
    });
    try {
      // A live stream never "answers" here: the app hands it over instead
      const answer = await Promise.race([stream, answered]);
      if (answer instanceof Response) return answer;

      const headers = new Headers();
      for (const [name, value] of Object.entries(answer.headers)) {
        if (name === "connection" || name === "transfer-encoding" || value === undefined) continue;
        // Several cookies are several headers, never one
        for (const one of Array.isArray(value) ? value : [value]) headers.append(name, String(one));
      }
      const empty = request.method === "HEAD" || [204, 205, 304].includes(answer.statusCode);
      return new Response(empty ? null : new Uint8Array(answer.rawPayload), {
        status: answer.statusCode,
        headers,
      });
    } finally {
      waiting.delete(id);
    }
  };
}
