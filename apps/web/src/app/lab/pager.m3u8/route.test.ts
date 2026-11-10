// @vitest-environment node
// The iPhone lab's live audio stream (decision 35): silence until the alarm time, then pager
// beeps, as an HLS live playlist that iOS keeps playing with the phone locked.
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const START = Date.parse("2026-11-10T15:00:00Z");
const get = (query: string) =>
  GET(new NextRequest(`http://localhost:3000/lab/pager.m3u8?${query}`));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function at(ms: number) {
  vi.useFakeTimers({ now: START + ms });
}

const segments = (body: string) => body.split("\n").filter((l) => l.startsWith("/lab/"));

describe("GET /lab/pager.m3u8", () => {
  it("is off unless LAB_PAGES=1 (staging only)", async () => {
    vi.stubEnv("LAB_PAGES", "");
    expect((await get(`start=${START}&ringAt=${START + 30_000}`)).status).toBe(404);
  });

  it("before the alarm: a live playlist of silent segments, never cached", async () => {
    vi.stubEnv("LAB_PAGES", "1");
    at(10_000);
    const res = await get(`start=${START}&ringAt=${START + 30_000}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/vnd.apple.mpegurl");
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.text();
    expect(body.startsWith("#EXTM3U\n")).toBe(true);
    // Live: no end tag, so the player keeps asking for more
    expect(body).not.toContain("#EXT-X-ENDLIST");
    expect(segments(body).length).toBeGreaterThanOrEqual(3);
    expect(segments(body).every((s) => s.startsWith("/lab/silence.m2t"))).toBe(true);
  });

  it("from the alarm time on: pager beeps", async () => {
    vi.stubEnv("LAB_PAGES", "1");
    at(40_000);
    const body = await (await get(`start=${START}&ringAt=${START + 30_000}`)).text();
    expect(segments(body).at(-1)?.startsWith("/lab/beep.m2t")).toBe(true);
  });

  it("numbers segments by time, so each refresh moves the window forward", async () => {
    vi.stubEnv("LAB_PAGES", "1");
    at(20_000);
    const first = await (await get(`start=${START}&ringAt=${START + 60_000}`)).text();
    at(24_200);
    const later = await (await get(`start=${START}&ringAt=${START + 60_000}`)).text();
    const seq = (b: string) => Number(/#EXT-X-MEDIA-SEQUENCE:(\d+)/.exec(b)?.[1]);
    expect(seq(later)).toBe(seq(first) + 2);
    // The same file repeats: each segment restarts its timestamps
    expect(first).toContain("#EXT-X-DISCONTINUITY\n");
  });

  it.each(["", "start=abc&ringAt=1", `start=${START}`, `start=${START}&ringAt=${START + 1e10}`])(
    "refuses bad times %j",
    async (query) => {
      vi.stubEnv("LAB_PAGES", "1");
      at(1_000);
      expect((await get(query)).status).toBe(400);
    },
  );
});
