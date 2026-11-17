import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadTaps, saveTaps, savedFor, sendTaps, type SavedTap } from "./taps";

const tap = (over: Partial<SavedTap> & { id: string }): SavedTap => ({
  kind: "ready",
  orderId: "o1",
  number: "034",
  path: "/v1/orders/o1/ready",
  at: 0,
  ...over,
});

beforeEach(() => window.localStorage.clear());

describe("saved taps", () => {
  it("survive a reload, in order", () => {
    saveTaps([tap({ id: "a" }), tap({ id: "b", kind: "undo", path: "/v1/orders/o1/undo" })]);
    expect(loadTaps().map((t) => t.id)).toEqual(["a", "b"]);
    saveTaps([]);
    expect(window.localStorage.getItem("ordorago:staff-taps")).toBeNull();
  });

  it("ignore anything that isn't a tap for our own API", () => {
    window.localStorage.setItem(
      "ordorago:staff-taps",
      JSON.stringify([
        tap({ id: "ok" }),
        { ...tap({ id: "x" }), path: "https://evil.example/" },
        3,
      ]),
    );
    expect(loadTaps().map((t) => t.id)).toEqual(["ok"]);
    window.localStorage.setItem("ordorago:staff-taps", "not json");
    expect(loadTaps()).toEqual([]);
  });

  it("the card shows the order's last saved tap", () => {
    const taps = [
      tap({ id: "a" }),
      tap({ id: "b", kind: "undo" }),
      tap({ id: "c", orderId: "o2" }),
    ];
    expect(savedFor(taps, "o1")?.id).toBe("b");
    expect(savedFor(taps, "o3")).toBeNull();
  });
});

describe("sendTaps", () => {
  it("sends in order and stops at the first network failure, keeping the rest", async () => {
    const sent: string[] = [];
    const left = await sendTaps(
      [tap({ id: "a" }), tap({ id: "b" }), tap({ id: "c" })],
      async (t) => {
        if (t.id === "b") throw new TypeError("Failed to fetch");
        sent.push(t.id);
      },
      () => {},
    );
    expect(sent).toEqual(["a"]);
    expect(left.map((t) => t.id)).toEqual(["b", "c"]);
  });

  it("drops and reports a tap the API refuses, then carries on", async () => {
    const refused = vi.fn();
    const left = await sendTaps(
      [tap({ id: "a" }), tap({ id: "b" })],
      async (t) => {
        if (t.id === "a") throw new Error("409");
      },
      refused,
    );
    expect(left).toEqual([]);
    expect(refused).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }), expect.any(Error));
  });
});
