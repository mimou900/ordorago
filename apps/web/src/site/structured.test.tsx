import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { GET } from "../app/llms.txt/route";
import { homeThings, Structured, trailThing } from "./structured";

vi.stubEnv("SITE_ORIGIN", "https://ordorago.com");
vi.stubEnv("APP_ORIGIN", "https://app.ordorago.com");
const questions = [{ id: "a", q: "Is it <b>safe</b>?", a: "Yes. </script><script>alert(1)" }];

describe("what machines are told", () => {
  it("is who we are and the real prices, with no rating we don't have", () => {
    const things = homeThings("lt", "A pager.", questions);
    expect(things.map((t) => t["@type"])).toEqual([
      "Organization",
      "WebSite",
      "SoftwareApplication",
      "FAQPage",
    ]);
    const app = things[2] as { url: string; offers: { price: number }[] };
    expect(app.url).toBe("https://ordorago.com/lt");
    expect(app.offers.map((o) => o.price)).toEqual([0, 39]);
    expect(JSON.stringify(things)).not.toMatch(/Rating|[Rr]eview/);
  });

  it("cannot be broken out of by a text", () => {
    const { container } = render(<Structured things={homeThings("en", "x", questions)} />);
    const script = container.querySelector("script") as HTMLScriptElement;
    expect(script.innerHTML).not.toContain("<");
    expect(JSON.parse(script.innerHTML)["@graph"][3].mainEntity[0].name).toBe("Is it <b>safe</b>?");
  });

  it("numbers the way to a page", () => {
    expect(
      trailThing("fr", [
        ["ORDORAGO", "/"],
        ["Où", "/restaurants"],
      ]).itemListElement,
    ).toEqual([
      { "@type": "ListItem", position: 1, name: "ORDORAGO", item: "https://ordorago.com/fr" },
      { "@type": "ListItem", position: 2, name: "Où", item: "https://ordorago.com/fr/restaurants" },
    ]);
  });

  it("llms.txt says the same in plain text", async () => {
    const text = await GET().text();
    expect(text.startsWith("# ORDORAGO\n\n> Replace shouted numbers")).toBe(true);
    expect(text).toContain("€39 a month, €29 a month paid yearly, or €19 a month");
    expect(text).toContain("](https://ordorago.com/en/restaurants/france)");
    expect(text).toContain("Lietuvių, Français, English. Each customer sees");
    expect(text).not.toMatch(/\{|undefined|site\./);
  });
});
