import { screen } from "@testing-library/react";
import { axe } from "vitest-axe";
import { describe, expect, it } from "vitest";
import { renderWithIntl } from "../../../test/render";
import { ReviewStatus } from "./ReviewStatus";

describe("a restaurant we could not check", () => {
  it("gives one way forward, by email", async () => {
    const { container } = renderWithIntl(<ReviewStatus signOut={null} />);
    expect(
      screen.getByRole("heading", { level: 1, name: "We couldn't check your restaurant" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Write to support@ordorago.com" }).getAttribute("href"),
    ).toBe("mailto:support@ordorago.com");
    expect((await axe(container)).violations).toEqual([]);
  });
});
