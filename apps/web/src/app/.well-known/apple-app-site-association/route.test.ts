// @vitest-environment node
import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("GET /.well-known/apple-app-site-association", () => {
  it("names the App Clip, and the full app for counter links once installed", async () => {
    const res = GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(await res.json()).toEqual({
      appclips: { apps: ["ZDUL8RVQSJ.com.ordorago.app.Clip"] },
      applinks: {
        details: [{ appIDs: ["ZDUL8RVQSJ.com.ordorago.app"], components: [{ "/": "/r/*" }] }],
      },
    });
  });
});
