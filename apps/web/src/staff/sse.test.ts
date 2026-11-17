import { afterEach, describe, expect, it, vi } from "vitest";
import { parseSse, readStream, StreamRefused } from "./sse";

describe("parseSse", () => {
  it("reads named events and keeps an unfinished one for later", () => {
    const { events, rest } = parseSse(
      `retry: 3000\n\n:${" ".repeat(20)}\n\nevent: queue\ndata: {"orders":[]}\n\nevent: order\ndata: {"id"`,
    );
    expect(events).toEqual([{ event: "queue", data: '{"orders":[]}' }]);
    expect(rest).toBe('event: order\ndata: {"id"');
  });

  it("handles CRLF line ends and missing spaces", () => {
    const { events } = parseSse("event:ping\r\ndata:{}\r\n\r\n");
    expect(events).toEqual([{ event: "ping", data: "{}" }]);
  });
});

describe("readStream", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends the headers, then delivers events split across chunks", async () => {
    const chunks = ["event: queue\nda", 'ta: {"orders":[]}\n\nevent: ping\ndata: {}\n\n'];
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const c of chunks) controller.enqueue(new TextEncoder().encode(c));
        controller.close();
      },
    });
    const fetchMock = vi.fn(async () => new Response(body, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const seen: string[] = [];
    await readStream(
      "http://api/stream",
      { headers: { authorization: "Device k" }, signal: new AbortController().signal },
      (e) => seen.push(e.event),
    );
    expect(seen).toEqual(["queue", "ping"]);
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.headers).toMatchObject({ authorization: "Device k" });
  });

  it("rejects with the status when the API refuses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 401 })),
    );
    await expect(
      readStream(
        "http://api/stream",
        { headers: {}, signal: new AbortController().signal },
        () => {},
      ),
    ).rejects.toEqual(new StreamRefused(401));
  });
});
