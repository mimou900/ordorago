// @vitest-environment node
import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("GET /sw-config.json", () => {
  it("names the API the service worker may call, from the server's own settings", async () => {
    const res = GET();
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ api: "http://localhost:4000" });
  });
});
