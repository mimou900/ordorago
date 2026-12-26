// The functions' connection to Postgres, made with Deno's own network calls. On Supabase
// (Deno 2.1), Node's TLS on top of an open socket loses answers bigger than one TLS record
// (16 KB): the query then never ends. Measured on 2026-12-26: a restaurant with 60 orders
// waiting was enough. Deno's own TLS has no such limit, and checks the server's certificate.
import { EventEmitter } from "node:events";

/** The part of Deno's connections we use. */
export interface Conn {
  read(into: Uint8Array): Promise<number | null>;
  write(data: Uint8Array): Promise<number>;
  close(): void;
  setNoDelay?(on: boolean): void;
}

export interface Net {
  connect(to: { hostname: string; port: number }): Promise<Conn>;
  startTls(conn: Conn, options: { hostname: string }): Promise<Conn>;
}

const SSL_REQUEST = new Uint8Array([0, 0, 0, 8, 4, 210, 22, 47]);
const YES = "S".charCodeAt(0);
const CHUNK = 65_536;

/** `secure: false` only for a database on the same computer. */
export async function openSocket(
  net: Net,
  to: { hostname: string; port: number; secure: boolean },
): Promise<PostgresSocket> {
  const { hostname, port, secure } = to;
  let conn = await net.connect({ hostname, port });
  try {
    conn.setNoDelay?.(true);
    if (secure) {
      await writeAll(conn, SSL_REQUEST);
      const answer = new Uint8Array(1);
      await conn.read(answer);
      if (answer[0] !== YES) throw new Error("The database refused an encrypted connection");
      conn = await net.startTls(conn, { hostname });
    }
  } catch (error) {
    close(conn);
    throw error;
  }
  return new PostgresSocket(conn, secure);
}

async function writeAll(conn: Conn, data: Uint8Array) {
  for (let at = 0; at < data.length;) at += await conn.write(data.subarray(at));
}

function close(conn: Conn) {
  try {
    conn.close();
  } catch {
    // It was closed already
  }
}

/** What the `postgres` package needs of a socket. */
export class PostgresSocket extends EventEmitter {
  /** The encryption is settled: the package doesn't start its own. */
  readonly negotiated = true;
  readonly secure: boolean;
  destroyed = false;
  readonly #conn: Conn;
  #writes: Promise<void> = Promise.resolve();
  #unsent = 0;
  #reading = false;
  #paused = false;

  constructor(conn: Conn, secure: boolean) {
    super();
    this.secure = secure;
    this.#conn = conn;
    // Nothing is read before somebody listens
    this.on("newListener", (event) => {
      if (event === "data") queueMicrotask(() => void this.#read());
    });
  }

  write(data: Uint8Array): boolean {
    if (this.destroyed) return false;
    // The package writes into the same memory again
    const copy = new Uint8Array(data);
    this.#unsent += copy.length;
    this.#writes = this.#writes
      .then(async () => {
        if (this.destroyed) return;
        await writeAll(this.#conn, copy);
        this.#unsent -= copy.length;
        if (this.#unsent === 0) this.emit("drain");
      })
      .catch((error: unknown) => this.destroy(error));
    return this.#unsent < CHUNK;
  }

  end(data?: Uint8Array) {
    if (data) this.write(data);
    void this.#writes.then(() => this.destroy());
  }

  destroy(error?: unknown) {
    if (this.destroyed) return;
    this.destroyed = true;
    close(this.#conn);
    if (error) this.emit("error", error);
    this.emit("close");
  }

  pause() {
    this.#paused = true;
  }

  resume() {
    this.#paused = false;
    void this.#read();
  }

  async #read() {
    if (this.#reading) return;
    this.#reading = true;
    try {
      while (!this.#paused && !this.destroyed) {
        // New memory each time: the package keeps parts of an answer until the rest is there
        const into = Buffer.allocUnsafeSlow(CHUNK);
        const size = await this.#conn.read(into);
        if (size === null) return this.destroy();
        this.emit("data", into.subarray(0, size));
      }
    } catch (error) {
      this.destroy(error);
    } finally {
      this.#reading = false;
    }
  }
}
