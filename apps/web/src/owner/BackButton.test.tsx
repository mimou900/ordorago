import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BackButton } from "./BackButton";

afterEach(cleanup);

it("is a named link when it leads to a page", () => {
  render(<BackButton label="Back" href="/owner" />);
  expect(screen.getByRole("link", { name: "Back" })).toHaveProperty(
    "href",
    `${location.origin}/owner`,
  );
});

it("is a named button when it goes one step back on the same page", () => {
  const back = vi.fn();
  render(<BackButton label="All kinds" onClick={back} />);
  fireEvent.click(screen.getByRole("button", { name: "All kinds" }));
  expect(back).toHaveBeenCalledOnce();
});
