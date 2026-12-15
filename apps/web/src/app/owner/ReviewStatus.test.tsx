import { screen } from "@testing-library/react";
import { axe } from "vitest-axe";
import { describe, expect, it } from "vitest";
import { renderWithIntl } from "../../../test/render";
import { ReviewStatus } from "./ReviewStatus";

describe("where the restaurant's check stands", () => {
  it("while pending: the usual delay, what happens, and the locations meanwhile", async () => {
    const { container } = renderWithIntl(
      <ReviewStatus
        status="pending"
        locations={[{ id: "b1", name: "Vilnius" }]}
        signOut={<button type="button">Sign out</button>}
      />,
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "We're checking your restaurant" }),
    ).toBeTruthy();
    expect(
      screen.getByText("Usually within one working day. We'll email you as soon as it's done."),
    ).toBeTruthy();
    expect(screen.getAllByRole("listitem").length).toBe(4);
    expect(screen.getByRole("link", { name: "Settings for Vilnius" }).getAttribute("href")).toBe(
      "/owner/locations/b1",
    );
    // No tablet set-up and no fake progress while waiting
    expect(screen.queryByText("Set up a tablet for orders")).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect((await axe(container)).violations).toEqual([]);
  });

  it("when not approved: one way forward, by email", async () => {
    const { container } = renderWithIntl(
      <ReviewStatus status="rejected" locations={[]} signOut={null} />,
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "We couldn't check your restaurant" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Write to support@ordorago.com" }).getAttribute("href"),
    ).toBe("mailto:support@ordorago.com");
    expect((await axe(container)).violations).toEqual([]);
  });
});
