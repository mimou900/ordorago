import { createServer, type Server } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { probePostgres, probeRedis } from "./probes.ts";

let server: Server | undefined;

afterEach(() => {
  server?.close();
  server = undefined;
});

/** Starts a TCP server on a random port that answers the first packet with `reply`. */
async function fakeServer(reply: string | null): Promise<number> {
  const started = createServer((socket) => {
    socket.once("data", () => {
      if (reply !== null) socket.write(reply);
    });
  });
  server = started;
  await new Promise<void>((resolve) => started.listen(0, "127.0.0.1", resolve));
  const address = started.address();
  if (address === null || typeof address === "string") throw new Error("no port");
  return address.port;
}

describe("probeRedis", () => {
  it("passes when the server answers PING with PONG", async () => {
    const port = await fakeServer("+PONG\r\n");
    await expect(probeRedis(new URL(`redis://127.0.0.1:${port}`))).resolves.toEqual({ ok: true });
  });

  it("fails when something else answers", async () => {
    const port = await fakeServer("HTTP/1.1 400 Bad Request\r\n");
    const result = await probeRedis(new URL(`redis://127.0.0.1:${port}`));
    expect(result).toMatchObject({ ok: false });
  });

  it("fails when nothing is listening", async () => {
    const port = await fakeServer(null);
    server?.close();
    const result = await probeRedis(new URL(`redis://127.0.0.1:${port}`), 500);
    expect(result).toMatchObject({ ok: false });
  });

  it("fails on timeout when the server never answers", async () => {
    const port = await fakeServer(null);
    const result = await probeRedis(new URL(`redis://127.0.0.1:${port}`), 200);
    expect(result).toEqual({ ok: false, reason: "no answer within 200 ms" });
  });
});

describe("probePostgres", () => {
  it("passes when the server answers the SSL request with N", async () => {
    const port = await fakeServer("N");
    const url = new URL(`postgres://u:p@127.0.0.1:${port}/db`);
    await expect(probePostgres(url)).resolves.toEqual({ ok: true });
  });

  it("passes when the server answers the SSL request with S", async () => {
    const port = await fakeServer("S");
    const url = new URL(`postgres://u:p@127.0.0.1:${port}/db`);
    await expect(probePostgres(url)).resolves.toEqual({ ok: true });
  });

  it("fails when a non-Postgres server answers", async () => {
    const port = await fakeServer("+PONG\r\n");
    const result = await probePostgres(new URL(`postgres://u:p@127.0.0.1:${port}/db`));
    expect(result).toMatchObject({ ok: false });
  });
});
