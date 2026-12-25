import { fireEvent, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { axe } from "vitest-axe";
import { draw } from "@/owner/look";
import { renderWithIntl } from "../../../../test/render";
import { Plans } from "./Plans";

it("shows what each choice costs, and that nothing can be paid yet", async () => {
  const { container } = renderWithIntl(
    <Plans name="Kebabas Jonas" look={draw(null)} starts="23 January" />,
  );
  expect((await axe(container)).violations).toEqual([]);
  expect(screen.getByText("23 January", { exact: false })).toBeTruthy();
  expect(screen.getByText("27 months")).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Monthly" }));
  expect(screen.getByText("Plus €290 once for the design")).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: /Multi-branch/ }));
  expect(screen.getByText("Then every month")).toBeTruthy();
  expect(screen.queryByText(/for the design/)).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
});
