import { describe, expect, it } from "vitest";
import { customerDocument } from "./document";
import type { PageConfig } from "./client";

const base = {
  locale: "en",
  dir: "ltr" as const,
  title: "Kepykla",
  body: "<p>…</p>",
  production: true,
};

describe("customerDocument", () => {
  it("offers the App Clip card on a counter's page, without a script", () => {
    const config = {
      apiUrl: "https://api.ordorago.com",
      branch: { code: "gbd7byn4" },
    } as unknown as PageConfig;
    const { html } = customerDocument({ ...base, config });
    expect(html).toContain(
      '<meta name="apple-itunes-app" content="app-id=6846867240, app-clip-bundle-id=com.ordorago.app.Clip, app-clip-display=card">',
    );
  });

  it("offers nothing on the not-found page", () => {
    expect(customerDocument(base).html).not.toContain("apple-itunes-app");
  });
});
