import { describe, expect, it } from "vitest";
import { CLIP_S, IOS_LIMIT_S, ringOrder } from "./ring.ts";

describe("the READY ring", () => {
  it("fills 25 seconds with the two pager sounds taking turns, the louder first", () => {
    expect(ringOrder(25)).toEqual([0, 1, 0, 1, 0]);
  });

  it("stays under iOS's 30-second limit for notification sounds, however long it is asked for", () => {
    for (const asked of [25, 30, 45, 120]) {
      expect(ringOrder(asked).length * CLIP_S).toBeLessThan(IOS_LIMIT_S);
    }
  });

  it("rings long enough to bridge the 30 s between reminders almost without a break", () => {
    expect(ringOrder(25).length * CLIP_S).toBeGreaterThanOrEqual(20);
  });

  it("plays one pager sound for a single ring", () => {
    expect(ringOrder(CLIP_S)).toEqual([0]);
  });
});
