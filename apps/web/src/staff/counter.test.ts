import { describe, expect, it } from "vitest";
import { qrSvg } from "@/lib/qr";
import { GET } from "@/app/qr/[code]/route";
import { counterLayout, newNumbers, PREPARING_SHOWN, READY_SHOWN } from "./counter";

const nums = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1).padStart(3, "0"));

describe("counter screen's places", () => {
  it("puts the newest ready number on the big tile and the others after it, newest first", () => {
    expect(counterLayout(["034", "036", "039"], ["040"])).toEqual({
      newest: "039",
      others: ["036", "034"],
      othersMore: 0,
      preparing: ["040"],
      preparingMore: 0,
      fit: 1,
    });
    expect(counterLayout([]).newest).toBeUndefined();
  });

  it("shows up to 19 ready numbers; beyond that the last place counts the rest", () => {
    expect(counterLayout(nums(READY_SHOWN))).toMatchObject({ newest: "019", othersMore: 0 });
    expect(counterLayout(nums(READY_SHOWN)).others).toHaveLength(READY_SHOWN - 1);
    const rush = counterLayout(nums(60));
    expect(rush.others).toHaveLength(READY_SHOWN - 2);
    expect(1 + rush.others.length + rush.othersMore).toBe(60);
  });

  it("keeps the oldest 18 being prepared and counts the rest", () => {
    expect(counterLayout([], nums(PREPARING_SHOWN)).preparingMore).toBe(0);
    const rush = counterLayout([], nums(60));
    expect(rush.preparing).toEqual(nums(PREPARING_SHOWN - 1));
    expect(rush.preparing.length + rush.preparingMore).toBe(60);
  });

  it("shrinks numbers longer than three characters so they fit their tile", () => {
    expect(counterLayout(["1034"]).fit).toBe(0.75);
    expect(counterLayout(["7"], ["AB0034"]).fit).toBe(0.5);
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
