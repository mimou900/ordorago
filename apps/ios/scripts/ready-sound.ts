// Writes the READY sounds the iPhone plays, from the pager clips in scripts/sounds/ (ring.ts):
//   Customer/Sounds/ready.caf  one pager sound (5 s), for READY and reminder
//                              notifications. A reminder follows every 5 s, each
//                              with a buzz, so a locked phone rings and buzzes until "I'm
//                              coming".
//   Customer/Sounds/chime.caf  one pager sound, which the open app repeats with a vibration.
// Both clips are brought to the same loudness first (the second was recorded 9 dB softer).
// Needs ffmpeg on the PATH (IMA4 CAF, the compressed format iOS accepts for these sounds).
// Run: pnpm --filter @ordorago/ios sound
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { REALERT_EVERY_MS } from "@ordorago/shared/push";
import { CLIPS, CLIP_S, ringOrder } from "./ring.ts";

const sources = fileURLToPath(new URL("./sounds/", import.meta.url));
const out = fileURLToPath(new URL("../Customer/Sounds/", import.meta.url));
mkdirSync(out, { recursive: true });

/** Mono 22.05 kHz at one loudness, cut to exactly one clip, with 20 ms fades against clicks. */
const level = `aformat=channel_layouts=mono,aresample=22050,loudnorm=I=-12:TP=-1:LRA=11,aresample=22050,atrim=0:${CLIP_S},afade=t=in:d=0.02,afade=t=out:st=${CLIP_S - 0.02}:d=0.02`;

function write(name: string, order: number[]) {
  const inputs = order.flatMap((clip) => [
    "-i",
    join(sources, CLIPS[clip % CLIPS.length] ?? CLIPS[0]),
  ]);
  const levelled = order.map((_, i) => `[${i}:a]${level}[c${i}]`).join(";");
  const joined = `${order.map((_, i) => `[c${i}]`).join("")}concat=n=${order.length}:v=0:a=1[out]`;
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    ...inputs,
    "-filter_complex",
    `${levelled};${joined}`,
    "-map",
    "[out]",
    "-c:a",
    "adpcm_ima_qt",
    join(out, `${name}.caf`),
  ]);
}

write("ready", ringOrder(REALERT_EVERY_MS / 1000));
write("chime", ringOrder(CLIP_S));
console.log("Wrote Customer/Sounds/ready.caf and chime.caf");
