// Writes the READY ring the iPhone plays (a stand-in until the commissioned chime, CLAUDE.md):
//   Customer/Sounds/ready.caf  about 25 s of a rising two-note bell, for READY and reminder
//                              notifications. iOS plays a notification sound for up to 30 s,
//                              and a reminder follows every 30 s, so a locked phone keeps
//                              ringing until "I'm coming".
//   Customer/Sounds/chime.caf  one ring, which the open app repeats with a vibration.
// Needs ffmpeg on the PATH (IMA4 CAF, the compressed format iOS accepts for these sounds).
// Run: pnpm --filter @ordorago/ios sound
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ringSamples, wav } from "./ring.ts";

const out = fileURLToPath(new URL("../Customer/Sounds/", import.meta.url));
mkdirSync(out, { recursive: true });
const temp = mkdtempSync(join(tmpdir(), "ordorago-sound-"));
try {
  for (const [name, seconds] of [
    ["ready", 25],
    ["chime", 1.6],
  ] as const) {
    const source = join(temp, `${name}.wav`);
    writeFileSync(source, wav(ringSamples(seconds)));
    execFileSync("ffmpeg", [
      "-y",
      "-loglevel",
      "error",
      "-i",
      source,
      "-c:a",
      "adpcm_ima_qt",
      join(out, `${name}.caf`),
    ]);
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
console.log("Wrote Customer/Sounds/ready.caf and chime.caf");
