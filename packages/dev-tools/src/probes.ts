import { connect } from "node:net";

export type ProbeResult = { ok: true } | { ok: false; reason: string };

/**
 * Opens a TCP connection, sends `payload` and resolves with the first chunk the server
 * sends back. Rejects with a readable reason on refusal, early close or timeout.
 */
function exchange(url: URL, defaultPort: number, payload: Buffer, timeoutMs: number) {
  return new Promise<Buffer>((resolve, reject) => {
    const socket = connect({ host: url.hostname, port: Number(url.port || defaultPort) });
    const fail = (reason: string) => {
      socket.destroy();
      reject(new Error(reason));
    };
    socket.setTimeout(timeoutMs, () => fail(`no answer within ${timeoutMs} ms`));
    socket.once("connect", () => socket.write(payload));
    socket.once("data", (chunk) => {
      socket.destroy();
      resolve(chunk);
    });
    socket.once("error", (error) => fail(error.message));
    socket.once("end", () => fail("connection closed without an answer"));
  });
}

async function probe(run: () => Promise<boolean>, expected: string): Promise<ProbeResult> {
  try {
    return (await run())
      ? { ok: true }
      : { ok: false, reason: `unexpected answer, not ${expected}` };
  } catch (error) {
    return { ok: false, reason: (error as Error).message };
  }
}

/** Sends a Redis PING and expects +PONG. */
export function probeRedis(url: URL, timeoutMs = 2000): Promise<ProbeResult> {
  return probe(async () => {
    const reply = await exchange(url, 6379, Buffer.from("PING\r\n"), timeoutMs);
    return reply.toString("utf8").startsWith("+PONG");
  }, "Redis");
}

/**
 * Sends a Postgres SSLRequest (length 8, code 80877103). A Postgres server answers with a
 * single byte, "S" or "N", before any authentication, so no credentials are sent.
 */
export function probePostgres(url: URL, timeoutMs = 2000): Promise<ProbeResult> {
  const sslRequest = Buffer.alloc(8);
  sslRequest.writeInt32BE(8, 0);
  sslRequest.writeInt32BE(80877103, 4);
  return probe(async () => {
    const reply = await exchange(url, 5432, sslRequest, timeoutMs);
    return reply.length === 1 && (reply[0] === 0x53 || reply[0] === 0x4e);
  }, "Postgres");
}
