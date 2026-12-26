// The bridge between an Edge Function's requests and the API, live streams included.
import Fastify, { type FastifyInstance } from "fastify";
import { PassThrough } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHandler } from "../src/serve.ts";

const secret = "s".repeat(40);
let app: FastifyInstance;
let handle: ReturnType<typeof createHandler>;
let left = 0;
let stream: PassThrough;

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
    stream = new PassThrough();
    reply.raw.on("close", () => {
      left += 1;
      stream.end();
    });
    void reply.type("text/event-stream").send(stream);
    stream.write("event: order\ndata: {}\n\n");
  });
  await app.ready();
  handle = createHandler(app, { proxySecret: secret, basePath: "/api" });
});
afterAll(() => app.close());

const ask = (path: string, init: RequestInit = {}, headers: Record<string, string> = {}) =>
  handle(
    new Request(`https://project.supabase.co/api${path}`, {
      ...init,
      headers: {
        "x-ordorago-proxy": secret,
        "x-forwarded-for": "203.0.113.7, 10.0.0.1",
        ...headers,
      },
    }),
  );

describe("the door", () => {
  it.each([
    ["no secret", { "x-ordorago-proxy": "" }],
    ["a wrong secret", { "x-ordorago-proxy": "t".repeat(40) }],
    ["no visitor address", { "x-forwarded-for": "" }],
  ])("answers 404 with %s", async (_what, headers) => {
    const res = await ask("/v1/echo", {}, headers);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "not_found" });
  });

  it("answers 404 outside the API's own path", async () => {
    const res = await handle(
      new Request("https://project.supabase.co/apiother/v1/echo", {
        headers: { "x-ordorago-proxy": secret, "x-forwarded-for": "203.0.113.7" },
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
    const seen = await res.json();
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
    expect((await sent.json()).body).toEqual([0, 200, 255]);
    const got = await ask("/v1/picture");
    expect([...new Uint8Array(await got.arrayBuffer())]).toEqual([0, 255, 137, 80]);
  });

  it("answers without a body where there is none", async () => {
    const res = await ask("/v1/nothing");
    expect(res.status).toBe(204);
    expect(res.body).toBeNull();
  });
});

describe("a live stream", () => {
  it("sends each event as it happens and ends with the app's stream", async () => {
    const res = await ask("/v1/stream");
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    const read = async () => new TextDecoder().decode((await reader.read()).value);
    expect(await read()).toContain("event: order");
    stream.write("event: ping\ndata: {}\n\n");
    expect(await read()).toContain("event: ping");
    stream.end();
    expect((await reader.read()).done).toBe(true);
  });

  it("tells the app when the page went away", async () => {
    const before = left;
    const res = await ask("/v1/stream");
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    await reader.read();
    await reader.cancel();
    await expect.poll(() => left).toBe(before + 1);
  });
});
