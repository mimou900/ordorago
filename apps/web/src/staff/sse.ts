// Server-Sent Events read through fetch, because EventSource cannot send a header and the
// tablet's key travels in one (never a cookie). Only what the API sends is parsed: named
// events with one data line, comments (padding) and retry lines.

export interface SseEvent {
  event: string;
  data: string;
}

/** Splits a growing text buffer into complete events; returns them and what is left. */
export function parseSse(buffer: string): { events: SseEvent[]; rest: string } {
  const events: SseEvent[] = [];
  const text = buffer.replace(/\r\n?/g, "\n");
  let start = 0;
  let cut: number;
  while ((cut = text.indexOf("\n\n", start)) >= 0) {
    const block = text.slice(start, cut);
    start = cut + 2;
    let event = "message";
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith(":")) continue;
      const colon = line.indexOf(":");
      const field = colon < 0 ? line : line.slice(0, colon);
      const value = colon < 0 ? "" : line.slice(colon + 1).replace(/^ /, "");
      if (field === "event") event = value;
      else if (field === "data") data.push(value);
    }
    if (data.length > 0) events.push({ event, data: data.join("\n") });
  }
  return { events, rest: text.slice(start) };
}

/**
 * Reads one stream until it ends or `signal` aborts. Resolves when the stream ends;
 * rejects with the HTTP status (as `StreamRefused`) when the API refuses it.
 */
export class StreamRefused extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`stream refused: ${status}`);
    this.status = status;
  }
}

/**
 * The server ends every stream after a while and expects the screen back at once. Only if it
 * isn't back within this time does the screen say "Reconnecting".
 */
export const RETURN_MS = 2_000;

export async function readStream(
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
  onEvent: (event: SseEvent) => void,
): Promise<void> {
  const response = await fetch(url, {
    headers: { accept: "text/event-stream", ...init.headers },
    signal: init.signal,
    cache: "no-store",
  });
  if (!response.ok || !response.body) throw new StreamRefused(response.status);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    const { events, rest } = parseSse(buffer);
    buffer = rest;
    for (const event of events) onEvent(event);
  }
}
