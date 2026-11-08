import { describe, expect, it } from "vitest";
import { createLogger, describeError } from "./log.ts";

describe("worker log", () => {
  it("writes one JSON line per event with its level and fields", () => {
    const lines: string[] = [];
    createLogger((l) => lines.push(l)).warn("sweep", { committed: 2 });
    expect(lines).toHaveLength(1);
    expect(lines[0]?.endsWith("\n")).toBe(true);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({ level: "warn", msg: "sweep", committed: 2 });
  });

  it("never lets a field overwrite the time, level or message", () => {
    const lines: string[] = [];
    createLogger((l) => lines.push(l)).info("real", { level: "fake", msg: "fake", time: "x" });
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({ level: "info", msg: "real" });
    expect(JSON.parse(lines[0] ?? "").time).not.toBe("x");
  });

  it("describes anything thrown", () => {
    expect(describeError(new Error("down"))).toBe("down");
    expect(describeError("plain text")).toBe("plain text");
  });
});
