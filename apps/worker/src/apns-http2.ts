// Requests to Apple over Node's own HTTP/2 client: one connection, kept open, and opened again
// when it closed.
import { connect, constants, type ClientHttp2Session } from "node:http2";
import type { ApnsAnswer, ApnsTransport } from "./apns.ts";

export function http2Transport(): ApnsTransport {
  let session: { origin: string; client: ClientHttp2Session } | null = null;

  function client(origin: string): ClientHttp2Session {
    if (session?.origin === origin && !session.client.closed && !session.client.destroyed)
      return session.client;
    const s = connect(origin);
    const forget = () => {
      if (session?.client === s) session = null;
    };
    // Errors reach the request that was waiting on it; the next send connects again
    s.on("error", forget);
    s.on("close", forget);
    s.on("goaway", forget);
    session = { origin, client: s };
    return s;
  }

  return {
    post: ({ origin, path }, headers, payload, timeoutMs) =>
      new Promise<ApnsAnswer>((resolve, reject) => {
        const request = client(origin).request({ ":method": "POST", ":path": path, ...headers });
        request.setTimeout(timeoutMs, () => {
          request.close(constants.NGHTTP2_CANCEL);
          reject(new Error("timeout"));
        });
        let status = 0;
        let body = "";
        request.setEncoding("utf8");
        request.on("response", (answer) => {
          status = Number(answer[":status"]);
        });
        request.on("data", (chunk: string) => {
          if (body.length < 2048) body += chunk;
        });
        request.on("end", () => {
          if (status > 0) resolve({ status, body });
          else reject(new Error("no answer"));
        });
        request.on("error", reject);
        request.end(payload);
      }),
    close() {
      session?.client.close();
      session = null;
    },
  };
}
