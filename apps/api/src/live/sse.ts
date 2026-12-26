// A Server-Sent Events response: named events with JSON data, a ping-event heartbeat, and a
// maximum lifetime after which the browser reconnects (and staff streams re-check sign-in).
import { PassThrough } from "node:stream";
import type { FastifyReply, FastifyRequest } from "fastify";

/**
 * Takes a stream over from Fastify, for a host without Node's own HTTP server (the Edge
 * Function): it sends `body` on with these headers, and destroys it when the page went away.
 */
export type HandOver = (request: FastifyRequest, headers: Headers, body: PassThrough) => void;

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
/**
 * Some proxies hold a response back until a few kilobytes have arrived, which would hold the
 * first event back too. A 2 KB comment at the start fills that buffer; browsers ignore it.
 */
const PADDING = `:${" ".repeat(2048)}\n\n`;
/**
 * Vercel's proxy sometimes keeps the newest piece of a stream until another one comes: a READY
 * then waited for the next heartbeat (measured 2026-12-26: 6 of 10 first messages). So a few
 * empty comments follow whatever was sent, for a bit over a second. With them all of 176
 * arrived, half within 0.24 seconds.
 */
const NUDGE = ":\n\n";
const NUDGE_STEPS_MS = [60, 60, 60, 60, 100, 100, 100, 200, 200, 300];

export function openEventStream(
  reply: FastifyReply,
  options: { heartbeatMs: number; maxMs: number; retryMs?: number; handOver?: HandOver },
): EventStream {
  const body = new PassThrough();
  const callbacks: (() => void)[] = [];
  let closed = false;
  let nudge: ReturnType<typeof setTimeout> | undefined;

  reply
    .header("content-type", "text/event-stream; charset=utf-8")
    .header("cache-control", "no-store, no-transform")
    // Tells nginx-style proxies not to buffer the stream
    .header("x-accel-buffering", "no");
  if (options.handOver) {
    const headers = new Headers();
    for (const [name, value] of Object.entries(reply.getHeaders()))
      if (value !== undefined) headers.set(name, String(value));
    reply.hijack();
    options.handOver(reply.request, headers, body);
  } else void reply.send(body);

  const write = (chunk: string) => {
    if (closed) return;
    body.write(chunk);
    clearTimeout(nudge);
    const follow = (at: number) => {
      const wait = NUDGE_STEPS_MS[at];
      if (wait === undefined) return;
      nudge = setTimeout(() => {
        if (closed) return;
        body.write(NUDGE);
        follow(at + 1);
      }, wait);
    };
    follow(0);
  };

  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    clearTimeout(lifetime);
    clearTimeout(nudge);
    body.end();
    for (const callback of callbacks.splice(0)) callback();
  };

  // An event, not a comment: the page sees it and knows the stream still works (decision 35)
  const heartbeat = setInterval(() => write("event: ping\ndata: {}\n\n"), options.heartbeatMs);
  const lifetime = setTimeout(close, options.maxMs);
  reply.raw.on("close", close);
  body.on("close", close);
  write(`retry: ${options.retryMs ?? RETRY_MS}\n\n`);
  write(PADDING);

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
