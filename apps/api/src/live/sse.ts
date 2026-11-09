// A Server-Sent Events response: named events with JSON data, a comment heartbeat, and a
// maximum lifetime after which the browser reconnects (and staff streams re-check sign-in).
import { PassThrough } from "node:stream";
import type { FastifyReply } from "fastify";

export interface EventStream {
  readonly closed: boolean;
  send(event: string, data: unknown): void;
  /** Sends a last event the page reacts to (stop listening), then closes. */
  finish(event: string): void;
  close(): void;
  onClose(callback: () => void): void;
}

/** How long the browser waits before reconnecting after the stream drops. */
const RETRY_MS = 3_000;

export function openEventStream(
  reply: FastifyReply,
  options: { heartbeatMs: number; maxMs: number },
): EventStream {
  const body = new PassThrough();
  const callbacks: (() => void)[] = [];
  let closed = false;

  reply
    .header("content-type", "text/event-stream; charset=utf-8")
    .header("cache-control", "no-store, no-transform")
    // Tells nginx-style proxies not to buffer the stream
    .header("x-accel-buffering", "no");
  void reply.send(body);

  const write = (chunk: string) => {
    if (!closed) body.write(chunk);
  };

  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    clearTimeout(lifetime);
    body.end();
    for (const callback of callbacks.splice(0)) callback();
  };

  const heartbeat = setInterval(() => write(": heartbeat\n\n"), options.heartbeatMs);
  const lifetime = setTimeout(close, options.maxMs);
  reply.raw.on("close", close);
  write(`retry: ${RETRY_MS}\n\n`);

  return {
    get closed() {
      return closed;
    },
    // JSON.stringify never emits a raw newline, so one data line is always enough
    send: (event, data) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
    finish(event) {
      write(`event: ${event}\ndata: {}\n\n`);
      close();
    },
    close,
    onClose(callback) {
      if (closed) callback();
      else callbacks.push(callback);
    },
  };
}
