import { describe, expect, it } from "vitest";
import { SAMPLE_RATE, ringSamples, wav } from "./ring.ts";

describe("the READY ring", () => {
  it("stays under iOS's 30-second limit for notification sounds", () => {
    expect(ringSamples(25).length / SAMPLE_RATE).toBeLessThan(30);
  });

  it("never clips and is loud enough to hear", () => {
    const samples = ringSamples(25);
    const peak = samples.reduce((max, s) => Math.max(max, Math.abs(s)), 0);
    expect(peak).toBeLessThanOrEqual(1);
    expect(peak).toBeGreaterThan(0.5);
  });

  it("starts softer than it carries on", () => {
    const samples = ringSamples(8);
    const peakOf = (from: number, to: number) =>
      samples
        .slice(from * SAMPLE_RATE, to * SAMPLE_RATE)
        .reduce((max, s) => Math.max(max, Math.abs(s)), 0);
    expect(peakOf(0, 1.6)).toBeLessThan(peakOf(4.8, 6.4));
  });

  it("writes a valid mono 16-bit WAV", () => {
    const file = wav(ringSamples(1));
    expect(file.toString("ascii", 0, 4)).toBe("RIFF");
    expect(file.readUInt16LE(22)).toBe(1);
    expect(file.readUInt32LE(24)).toBe(SAMPLE_RATE);
    expect(file.length).toBe(44 + Math.round(SAMPLE_RATE) * 2);
  });
});
