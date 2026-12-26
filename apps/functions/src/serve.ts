// Lets a Fastify app answer the web-standard requests an Edge Function gets, live streams
// included. Only our own front door (the Vercel project behind the API's address) may call: it
// sends a secret with every request and says which internet address the visitor has. Without
// the check anyone could call the function's public address directly and make that up.
import type { FastifyInstance } from "fastify";
import { sameSecret } from "./edge.ts";

export const PROXY_HEADER = "x-ordorago-proxy";

/** Set by the servers in between, or meant for them: the app never sees these. */
const NOT_PASSED_ON = /^(x-ordorago-|x-forwarded-|x-vercel-|cf-|sb-|connection$|content-length$)/;

const notFound = () => Response.json({ code: "not_found", message: "Not found." }, { status: 404 });

export function createHandler(
  app: FastifyInstance,
  options: { proxySecret: string; basePath: string },
) {
  return async function handle(request: Request): Promise<Response> {
    const { headers } = request;
    // Vercel replaces this header, so its first address is the visitor's
    const visitor = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (!visitor || !sameSecret(headers.get(PROXY_HEADER), options.proxySecret)) return notFound();

    const url = new URL(request.url);
    if (!url.pathname.startsWith(`${options.basePath}/`)) return notFound();
    // Asks Supabase for the function in Frankfurt; not the app's business
    url.searchParams.delete("forceFunctionRegion");
    const query = url.searchParams.size > 0 ? url.search : "";

    const passed = Object.fromEntries([...headers].filter(([name]) => !NOT_PASSED_ON.test(name)));
    const body = request.body ? Buffer.from(await request.arrayBuffer()) : undefined;
    const answer = await app.inject({
      method: request.method as "GET",
      url: url.pathname.slice(options.basePath.length) + query,
      headers: passed,
      remoteAddress: visitor,
      ...(body?.length ? { payload: body } : {}),
      payloadAsStream: true,
    });

    const out = new Headers();
    for (const [name, value] of Object.entries(answer.headers)) {
      if (name === "connection" || name === "transfer-encoding" || value === undefined) continue;
      // Several cookies are several headers, never one
      for (const one of Array.isArray(value) ? value : [value]) out.append(name, String(one));
    }

    const source = answer.stream();
    if (!String(answer.headers["content-type"] ?? "").startsWith("text/event-stream")) {
      const chunks: Buffer[] = [];
      for await (const chunk of source) chunks.push(chunk as Buffer);
      const empty = request.method === "HEAD" || [204, 205, 304].includes(answer.statusCode);
      return new Response(empty ? null : Buffer.concat(chunks), {
        status: answer.statusCode,
        headers: out,
      });
    }

    // The page went away: the app closes its stream and stops watching the branch
    const leave = () => void answer.raw.res.destroy();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        source.on("data", (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)));
        source.on("end", () => controller.close());
        source.on("error", (error) => controller.error(error));
      },
      cancel() {
        source.removeAllListeners("data").removeAllListeners("end").removeAllListeners("error");
        source.on("error", () => {});
        leave();
      },
    });
    return new Response(stream, { status: answer.statusCode, headers: out });
  };
}
