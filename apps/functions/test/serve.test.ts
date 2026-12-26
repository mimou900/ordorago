// The bridge between an Edge Function's requests and the API, live streams included.
import Fastify, { type FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openEventStream, type EventStream } from "@ordorago/api/sse";
import { createHandler, createStreams } from "../src/serve.ts";

const secret = "s".repeat(40);
let app: FastifyInstance;
let handle: ReturnType<typeof createHandler>;
let left = 0;
let stream: EventStream;
const streams = createStreams();

beforeAll(async () => {
  app = Fastify();
  app.addContentTypeParser("image/png", { parseAs: "buffer" }, (_r, body, done) =>
    done(null, body),
  );
  app.all("/v1/echo", async (request, reply) => {
    void reply.header("set-cookie", ["a=1; HttpOnly", "b=2"]);
    return {
      method: request.method,
      url: request.url,
      ip: request.ip,
      headers: request.headers,
      body: Buffer.isBuffer(request.body) ? [...request.body] : request.body,
    };
  });
  app.get("/v1/nothing", (_request, reply) => reply.status(204).send());
  app.get("/v1/picture", (_request, reply) =>
    reply.type("image/png").send(Buffer.from([0, 255, 137, 80])),
  );
  app.get("/v1/stream", (_request, reply) => {
    void reply.header("access-control-allow-origin", "https://app.example");
    stream = openEventStream(reply, {
      heartbeatMs: 60_000,
      maxMs: 60_000,
      retryMs: 500,
      handOver: streams.handOver,
    });
    stream.onClose(() => (left += 1));
    stream.send("order", { n: 1 });
  });
  await app.ready();
  handle = createHandler(app, { proxySecret: secret, basePath: "/api", streams });
});
afterAll(() => app.close());

const ask = (path: string, init: RequestInit = {}, headers: Record<string, string> = {}) =>
  handle(
    new Request(`https://project.supabase.co/api${path}`, {
      ...init,
      headers: {
        "x-ordorago-proxy": secret,
        "x-vercel-forwarded-for": "203.0.113.7",
        "x-forwarded-for": "198.51.100.9",
        ...headers,
      },
    }),
  );

describe("the door", () => {
  it.each([
    ["no secret", { "x-ordorago-proxy": "" }],
    ["a wrong secret", { "x-ordorago-proxy": "t".repeat(40) }],
    ["no visitor address", { "x-vercel-forwarded-for": "" }],
  ])("answers 404 with %s", async (_what, headers) => {
    const res = await ask("/v1/echo", {}, headers);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "not_found" });
  });

  it("answers 404 outside the API's own path", async () => {
    const res = await handle(
      new Request("https://project.supabase.co/apiother/v1/echo", {
        headers: { "x-ordorago-proxy": secret, "x-vercel-forwarded-for": "203.0.113.7" },
      }),
    );
    expect(res.status).toBe(404);
  });
});

describe("a request", () => {
  it("reaches the app with its path, query, headers, body and the visitor's address", async () => {
    const res = await ask(
      "/v1/echo?forceFunctionRegion=eu-central-1&a=1%202",
      { method: "POST", body: JSON.stringify({ n: 1 }) },
      { "content-type": "application/json", cookie: "s=1", "x-real-ip": "198.51.100.1" },
    );
    expect(res.status).toBe(200);
    const seen = (await res.json()) as { url: string; headers: Record<string, string> };
    expect(seen).toMatchObject({ method: "POST", ip: "203.0.113.7", body: { n: 1 } });
    expect(seen.url).toBe("/v1/echo?a=1+2");
    expect(seen.headers.cookie).toBe("s=1");
    expect(JSON.stringify(seen)).not.toContain(secret);
  });

  it("keeps two cookies apart", async () => {
    const res = await ask("/v1/echo");
    expect(res.headers.getSetCookie()).toEqual(["a=1; HttpOnly", "b=2"]);
  });

  it("carries bytes both ways unchanged", async () => {
    const sent = await ask(
      "/v1/echo",
      { method: "POST", body: new Uint8Array([0, 200, 255]) },
      { "content-type": "image/png" },
    );
    expect(((await sent.json()) as { body: number[] }).body).toEqual([0, 200, 255]);
    const got = await ask("/v1/picture");
    expect([...new Uint8Array(await got.arrayBuffer())]).toEqual([0, 255, 137, 80]);
  });

  it("answers without a body where there is none", async () => {
    const res = await ask("/v1/nothing");
    expect(res.status).toBe(204);
    expect(res.body).toBeNull();
  });
});

describe("a bad request", () => {
  it("that is too large is refused before it is all in memory", async () => {
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 64 * 1024;
        controller.enqueue(new Uint8Array(64 * 1024));
      },
    });
    const post = { method: "POST", body: endless, duplex: "half" } as RequestInit;
    expect((await ask("/v1/anything", post)).status).toBe(413);
    expect(sent).toBeLessThan(1024 * 1024);
  });

  it("that breaks off, or has a made-up method, only fails itself", async () => {
    const broken = new ReadableStream<Uint8Array>({
      start: (controller) => controller.error(new Error("the phone left")),
    });
    const post = { method: "POST", body: broken, duplex: "half" } as RequestInit;
    expect((await ask("/v1/anything", post)).status).toBe(400);
    expect((await ask("/v1/anything", { method: "FOO" })).status).toBe(405);
  });
});

describe("a live stream", () => {
  const readAll = (res: Response) => {
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    let text = "";
    /** Reads on until `part` came, or the stream ended. */
    const until = async (part: string) => {
      while (!text.includes(part)) {
        const { value, done } = await reader.read();
        if (done) return false;
        text += decoder.decode(value, { stream: true });
      }
      return true;
    };
    return { reader, until };
  };

  it("sends each event as it happens and ends with the app's stream", async () => {
    const res = await ask("/v1/stream");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(res.headers.get("access-control-allow-origin")).toBe("https://app.example");
    const { until } = readAll(res);
    expect(await until("retry: 500")).toBe(true);
    expect(await until('event: order\ndata: {"n":1}')).toBe(true);
    stream.send("order", { n: 2 });
    expect(await until('data: {"n":2}')).toBe(true);
    stream.close();
    expect(await until("never")).toBe(false);
  });

  it("tells the app when the page went away", async () => {
    const before = left;
    const { reader, until } = readAll(await ask("/v1/stream"));
    await until("event: order");
    await reader.cancel();
    await expect.poll(() => left).toBe(before + 1);
    expect(stream.closed).toBe(true);
  });

  it("keeps many open at once, each its own, and forgets the finished ones", async () => {
    const answers = await Promise.all(Array.from({ length: 20 }, () => ask("/v1/stream")));
    expect(await Promise.all(answers.map((r) => readAll(r).until('"n":1')))).toEqual(
      Array.from({ length: 20 }, () => true),
    );
    expect(streams.waiting.size).toBe(0);
  });
});
