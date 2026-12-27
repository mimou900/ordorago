import { describe, expect, it } from "vitest";
import { qrSvg } from "@/lib/qr";
import { GET } from "@/app/qr/[code]/route";
import { counterLayout, fitNumbers, newNumbers, PREPARING_SHOWN, READY_SHOWN } from "./counter";

const nums = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1).padStart(3, "0"));

describe("counter screen's places", () => {
  it("puts the newest ready number first", () => {
    expect(counterLayout(["034", "036", "039"], ["040"])).toEqual({
      ready: ["039", "036", "034"],
      readyMore: 0,
      preparing: ["040"],
      preparingMore: 0,
      characters: 3,
    });
    expect(counterLayout([]).ready).toEqual([]);
  });

  it("shows up to 19 ready numbers; beyond that the last place counts the rest", () => {
    expect(counterLayout(nums(READY_SHOWN))).toMatchObject({ readyMore: 0 });
    expect(counterLayout(nums(READY_SHOWN)).ready).toHaveLength(READY_SHOWN);
    const rush = counterLayout(nums(60));
    expect(rush.ready).toHaveLength(READY_SHOWN - 1);
    expect(rush.ready.length + rush.readyMore).toBe(60);
  });

  it("keeps the oldest 18 being prepared and counts the rest", () => {
    expect(counterLayout([], nums(PREPARING_SHOWN)).preparingMore).toBe(0);
    const rush = counterLayout([], nums(60));
    expect(rush.preparing).toEqual(nums(PREPARING_SHOWN - 1));
    expect(rush.preparing.length + rush.preparingMore).toBe(60);
  });

  it("numbers are big, and get smaller only when there are more of them", () => {
    const size = (count: number, characters = 3) =>
      fitNumbers(1100, 700, count, characters)?.size ?? 0;
    const sizes = [1, 2, 4, 6, 9, 12, 19].map((n) => size(n));
    expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
    expect(sizes[0]).toBeGreaterThan(450);
    expect(sizes.at(-1)).toBeGreaterThan(80);
    expect(size(1, counterLayout(["A034"]).characters)).toBeLessThan(size(1));
    expect(fitNumbers(600, 700, 1, 3, 150)?.size).toBe(150);
  });

  it("they always fit the space, on a wide screen and an upright one", () => {
    for (const [width, height] of [
      [1100, 700],
      [700, 900],
    ] as const)
      for (let count = 1; count <= READY_SHOWN; count += 1) {
        const fit = fitNumbers(width, height, count, 3);
        if (!fit) throw new Error("no size");
        const { columns, rows, gap, size } = fit;
        expect(columns * rows).toBeGreaterThanOrEqual(count);
        expect(rows * size + (rows - 1) * gap).toBeLessThanOrEqual(height);
        expect(columns * size * 1.7 + (columns - 1) * gap).toBeLessThanOrEqual(width);
      }
    expect(fitNumbers(0, 0, 3, 3)).toBeNull();
  });

  it("finds the numbers that just became ready", () => {
    expect(newNumbers(["034", "036"], ["034", "036", "039"])).toEqual(["039"]);
    expect(newNumbers(["034"], [])).toEqual([]);
  });
});

describe("QR code", () => {
  it("is an SVG on Pearl with Ink modules and nothing that runs", () => {
    const svg = qrSvg("https://example.test/r/demqr234");
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain('fill="#F6F4EE"');
    expect(svg).toContain('fill="#14161F"');
    expect(svg).not.toMatch(/<script|on\w+=/i);
    expect(qrSvg("https://example.test/r/demqr234", "paper")).toContain('fill="#FFFFFF"');
  });

  it("is served only for a real counter code, pointing at its customer page", async () => {
    const request = (code: string) =>
      GET({ nextUrl: new URL(`https://ordorago.test/qr/${code}`) } as never, {
        params: Promise.resolve({ code }),
      });
    const ok = await request("demqr234");
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("image/svg+xml");
    expect(ok.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(ok.headers.get("cache-control")).toMatch(/^private/);
    for (const bad of ["DEMQR234", "demqr23", "../etc/x", "demqr2340", "demqr23l"]) {
      expect((await request(bad)).status).toBe(404);
    }
  });
});
