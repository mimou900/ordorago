import { connect as nodeConnect, createServer, type Server, type Socket } from "node:net";
import type { AddressInfo } from "node:net";
import { connect, sql } from "@ordorago/db";
import { afterEach, describe, expect, it } from "vitest";
import { openSocket, type Conn, type Net } from "../src/socket.ts";

/** Deno's connections, played by Node's: every read is at most `piece` bytes. */
const connection = (socket: Socket, piece = 16_384): Conn => {
  const chunks: Buffer[] = [];
  let ended = false;
  let wake = () => {};
  socket.on("data", (chunk) => (chunks.push(chunk as Buffer), wake()));
  socket.on("close", () => ((ended = true), wake()));
  socket.on("error", () => {});
  return {
    async read(into) {
      while (!chunks.length && !ended) await new Promise<void>((next) => (wake = next));
      const chunk = chunks.shift();
      if (!chunk) return null;
      const size = Math.min(chunk.length, into.length, piece);
      into.set(chunk.subarray(0, size));
      if (size < chunk.length) chunks.unshift(chunk.subarray(size));
      return size;
    },
    write: (data) =>
      new Promise((sent, failed) =>
        socket.write(Buffer.from(data), (error) => (error ? failed(error) : sent(data.length))),
      ),
    close: () => socket.destroy(),
  };
};

const encrypted: string[] = [];
const net: Net = {
  connect: ({ hostname, port }) =>
    new Promise((opened, failed) => {
      const socket = nodeConnect({ host: hostname, port });
      socket.once("connect", () => opened(connection(socket)));
      socket.once("error", failed);
    }),
  startTls: (conn, { hostname }) => {
    encrypted.push(hostname);
    return Promise.resolve(conn);
  },
};

let server: Server | undefined;
afterEach(() => server?.close());
/** A server that answers the question for encryption, then sends back what it gets. */
const answering = async (answer: string) => {
  server = createServer((socket) => {
    socket.on("error", () => {});
    socket.once("data", () => {
      socket.write(answer);
      socket.on("data", (data) => socket.write(data));
    });
  });
  await new Promise<void>((ready) => server?.listen(0, "127.0.0.1", ready));
  return (server.address() as AddressInfo).port;
};

describe("a connection to Postgres", () => {
  const url = process.env.DATABASE_URL as string;
  const open = (max: number) =>
    connect(url, {
      max,
      socket: (hostname, port) => openSocket(net, { hostname, port, secure: false }),
    });

  it("brings answers of any size, many at once", async () => {
    const { db, close } = open(4);
    const sizes = [1, 60, 300, 5000, 60, 1, 5000, 300];
    const answers = await Promise.all(
      sizes.map((n) =>
        db.execute(sql`select g, repeat('x', 280) as v from generate_series(1, ${n}::int) g`),
      ),
    );
    expect(answers.map((rows) => rows.length)).toEqual(sizes);
    expect(answers[3]?.at(-1)).toEqual({ g: 5000, v: "x".repeat(280) });
    // And a question bigger than one write
    const long = "y".repeat(500_000);
    const [row] = await db.execute(sql`select length(${long}::text) as n`);
    expect(row).toEqual({ n: long.length });
    await close();
  });

  it("hears live messages", async () => {
    const { live, close } = open(2);
    const heard: string[] = [];
    await live.subscribe(
      "socket_test",
      (message) => heard.push(message),
      () => {},
    );
    await live.publish("socket_test", "hello");
    await expect.poll(() => heard).toEqual(["hello"]);
    await close();
  });
});

describe("encryption", () => {
  it("is agreed on before anything else is said", async () => {
    const port = await answering("S");
    const socket = await openSocket(net, { hostname: "127.0.0.1", port, secure: true });
    expect(encrypted).toEqual(["127.0.0.1"]);
    const got = new Promise((heard) => socket.once("data", (data) => heard(String(data))));
    socket.write(Buffer.from("hello"));
    expect(await got).toBe("hello");
    const closed = new Promise((done) => socket.once("close", () => done(true)));
    socket.end();
    expect(await closed).toBe(true);
    expect(socket.write(Buffer.from("late"))).toBe(false);
  });

  it("never goes on without it", async () => {
    const port = await answering("N");
    await expect(openSocket(net, { hostname: "127.0.0.1", port, secure: true })).rejects.toThrow(
      /refused an encrypted/,
    );
  });
});
