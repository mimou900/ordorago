// A minimal EventSource for tests: opens a real HTTP stream and reads its events one by one.
export interface SseEvent {
  /** The event name ("ping" for the heartbeat), or "comment" for a `:` line (padding). */
  event: string;
  data: unknown;
}

export interface SseClient {
  status: number;
  headers: Headers;
  /** Every event so far, pings and comments included. */
  events: SseEvent[];
  /** The next event that is not a ping or a comment, or null if none comes in time. */
  next(timeoutMs?: number): Promise<SseEvent | null>;
  /** The next heartbeat (ping event). */
  nextPing(timeoutMs?: number): Promise<SseEvent | null>;
  /** Resolves when the server ends the stream. */
  ended: Promise<void>;
  close(): void;
}

export async function openSse(
  url: string,
  headers: Record<string, string> = {},
): Promise<SseClient> {
  const abort = new AbortController();
  const res = await fetch(url, { headers, signal: abort.signal });
  const events: SseEvent[] = [];
  let read = 0;
  let readPings = 0;
  let wake: (() => void) | undefined;
  let done = false;

  const ended = (async () => {
    if (!res.body || res.status !== 200) {
      done = true;
      return;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      for (;;) {
        const { value, done: finished } = await reader.read();
        if (finished) break;
        buffer += decoder.decode(value, { stream: true });
        let cut: number;
        while ((cut = buffer.indexOf("\n\n")) >= 0) {
          const block = buffer.slice(0, cut);
          buffer = buffer.slice(cut + 2);
          let event = "message";
          let data: string | undefined;
          for (const line of block.split("\n")) {
            if (line.startsWith(":")) event = "comment";
            else if (line.startsWith("event: ")) event = line.slice(7);
            else if (line.startsWith("data: ")) data = line.slice(6);
          }
          if (event === "message" && data === undefined) continue; // retry: line
          events.push({ event, data: data === undefined ? undefined : JSON.parse(data) });
          wake?.();
        }
      }
    } catch {
      // aborted by the test
    } finally {
      done = true;
      wake?.();
    }
  })();

  async function waitFor(pick: () => SseEvent | undefined, timeoutMs: number) {
    const end = Date.now() + timeoutMs;
    for (;;) {
      const found = pick();
      if (found) return found;
      if (done || Date.now() >= end) return null;
      await new Promise<void>((resolve) => {
        wake = resolve;
        setTimeout(resolve, Math.max(1, end - Date.now()));
      });
    }
  }

  return {
    status: res.status,
    headers: res.headers,
    events,
    next: (timeoutMs = 3_000) =>
      waitFor(() => {
        while (read < events.length) {
          const e = events[read++] as SseEvent;
          if (e.event !== "comment" && e.event !== "ping") return e;
        }
        return undefined;
      }, timeoutMs),
    nextPing: (timeoutMs = 3_000) =>
      waitFor(() => {
        const pings = events.filter((e) => e.event === "ping");
        return pings[readPings] ? (pings[readPings++] as SseEvent) : undefined;
      }, timeoutMs),
    ended,
    close: () => abort.abort(),
  };
}
