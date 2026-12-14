import { describe, expect, it } from "vitest";
import { REALERT_EVERY_MS } from "@ordorago/shared/push";
import { CLIP_S, IOS_LIMIT_S, ringOrder } from "./ring.ts";

describe("the READY ring", () => {
  it("fills the 10 s between reminders with the two pager sounds taking turns, the louder first", () => {
    expect(ringOrder(10)).toEqual([0, 1]);
    expect(ringOrder(25)).toEqual([0, 1, 0, 1, 0]);
  });

  it("stays under iOS's 30-second limit for notification sounds, however long it is asked for", () => {
    for (const asked of [25, 30, 45, 120]) {
      expect(ringOrder(asked).length * CLIP_S).toBeLessThan(IOS_LIMIT_S);
    }
  });

  it("rings until the next reminder, without a gap", () => {
    expect(ringOrder(REALERT_EVERY_MS / 1000).length * CLIP_S).toBe(REALERT_EVERY_MS / 1000);
  });

  it("plays one pager sound for a single ring", () => {
    expect(ringOrder(CLIP_S)).toEqual([0]);
  });
});
