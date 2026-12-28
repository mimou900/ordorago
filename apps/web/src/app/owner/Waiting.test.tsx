import { existsSync } from "node:fs";
import { screen } from "@testing-library/react";
import { axe } from "vitest-axe";
import { describe, expect, it } from "vitest";
import type { Organization } from "@/lib/server-api";
import { renderWithIntl } from "../../../test/render";
import { Waiting } from "./Waiting";

const org: Organization = {
  id: "o1",
  name: "Bella Burger",
  country: "LT",
  role: "owner",
  reviewStatus: "pending",
  submittedAt: "2026-12-28T10:00:00Z",
  reviewedAt: null,
  look: null,
  details: {
    address: "Pilies g. 12, Vilnius",
    websiteUrl: "https://bella.example",
    phone: "+37061234567",
    freeDays: true,
  },
};

describe("while we check a restaurant", () => {
  it("says what happens next, shows the film, and has nothing to try", async () => {
    const { container } = renderWithIntl(<Waiting org={org} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "We're checking your restaurant",
    );
    expect(screen.getByText(/Your 30 free days start then/)).toBeTruthy();
    // The only way on is to correct what they sent
    const links = screen.getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/owner/fix"]);
    expect(links[0]?.textContent).toContain("Pilies g. 12, Vilnius");
    expect((await axe(container)).violations).toEqual([]);
  });

  it("promises no free days to a restaurant that had them", () => {
    const back = { ...org, details: { ...org.details, freeDays: false } } as Organization;
    renderWithIntl(<Waiting org={back} />);
    expect(screen.queryByText(/free days/)).toBeNull();
  });

  it("shows a manager nothing that is the owner's", () => {
    renderWithIntl(<Waiting org={{ ...org, role: "manager", details: null }} />);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it.each(["en", "fr", "lt"])("has its film in %s", (locale) => {
    const { container } = renderWithIntl(<Waiting org={org} />, locale);
    const film = container.querySelector("video");
    expect(film?.getAttribute("src")).toBe(`/site/film/how-${locale}.mp4`);
    expect(existsSync(`public${film?.getAttribute("src")}`)).toBe(true);
    expect(existsSync(`public${film?.getAttribute("poster")}`)).toBe(true);
  });

  it("shows the English film in a language that has none yet", () => {
    const { container } = renderWithIntl(<Waiting org={org} />, "de");
    expect(container.querySelector("video")?.getAttribute("src")).toBe("/site/film/how-en.mp4");
  });
});
