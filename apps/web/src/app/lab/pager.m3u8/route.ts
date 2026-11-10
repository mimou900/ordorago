// iPhone lab (decision 35, staging only): a live audio stream that is silent until the alarm
// time and then rings like a pager. iOS plays HLS live streams like web radio, including
// with the phone locked, so this tests whether a locked iPhone can ring without an app.
// Stateless: the start and alarm times come in the address. Off unless LAB_PAGES=1.
import type { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

/** Length of /lab/silence.m2t and /lab/beep.m2t (2 s of audio, as encoded). */
const SEGMENT_S = 2.043;
/** How many segments the live window lists. */
const WINDOW = 3;
/** A lab session lasts an hour at most. */
const MAX_MS = 60 * 60 * 1000;

const notFound = () => new Response("Not found", { status: 404 });
const bad = () => new Response("Bad times", { status: 400 });

export function GET(request: NextRequest) {
  if (process.env.LAB_PAGES !== "1") return notFound();
  const params = request.nextUrl.searchParams;
  const start = Number(params.get("start"));
  const ringAt = Number(params.get("ringAt"));
  const now = Date.now();
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(ringAt) ||
    start <= 0 ||
    start > now + 5_000 ||
    now - start > MAX_MS ||
    ringAt < start ||
    ringAt - start > MAX_MS
  ) {
    return bad();
  }

  // Segment n covers [start + n·SEGMENT, start + (n+1)·SEGMENT); the newest is the current one
  const current = Math.floor((now - start) / (SEGMENT_S * 1000));
  const first = Math.max(0, current - WINDOW + 1);
  const lines = [
    "#EXTM3U",
    "#EXT-X-VERSION:3",
    "#EXT-X-TARGETDURATION:3",
    `#EXT-X-MEDIA-SEQUENCE:${first}`,
    // Every segment is the same file again, so each one restarts its timestamps
    `#EXT-X-DISCONTINUITY-SEQUENCE:${first}`,
  ];
  for (let n = first; n <= current; n += 1) {
    const file = start + n * SEGMENT_S * 1000 >= ringAt ? "beep" : "silence";
    lines.push("#EXT-X-DISCONTINUITY", `#EXTINF:${SEGMENT_S},`, `/lab/${file}.m2t?n=${n}`);
  }
  return new Response(`${lines.join("\n")}\n`, {
    headers: {
      "content-type": "application/vnd.apple.mpegurl",
      "cache-control": "no-store",
    },
  });
}
