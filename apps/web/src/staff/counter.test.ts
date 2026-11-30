import { describe, expect, it } from "vitest";
import { qrSvg } from "@/lib/qr";
import { GET } from "@/app/qr/[code]/route";
import { counterLayout, MAX_SHOWN, newNumbers } from "./counter";

const nums = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1).padStart(3, "0"));

describe("counter grid (C1 to C3)", () => {
  it("big tiles up to 8 numbers, smaller ones beyond", () => {
    expect(counterLayout(nums(8))).toEqual({ shown: nums(8), more: 0, busy: false });
    expect(counterLayout(nums(9)).busy).toBe(true);
  });

  it("beyond 18 the oldest stay and the rest are counted, never cut mid-row", () => {
    const layout = counterLayout(nums(22));
    expect(layout.shown).toEqual(nums(MAX_SHOWN));
    expect(layout.more).toBe(4);
    expect(MAX_SHOWN % 6).toBe(0);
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
