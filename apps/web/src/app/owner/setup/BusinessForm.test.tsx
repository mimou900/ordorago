import { fireEvent, screen, waitFor } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bodyOf, mockApi, push, renderWithIntl } from "../../../../test/render";
import { BusinessForm } from "./BusinessForm";

afterEach(() => {
  vi.unstubAllGlobals();
  push.mockClear();
});

describe("your business", () => {
  it("has no accessibility violations and shows the tracker at step one", async () => {
    const { container } = renderWithIntl(<BusinessForm defaultCountry="LT" />);
    expect(
      screen.getByRole("img", { name: "Setup: signed in. Next, your business." }),
    ).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
  });

  it("creates the organization and moves on to the location", async () => {
    const fetchMock = mockApi({ status: 201, body: { id: "x" } });
    renderWithIntl(<BusinessForm defaultCountry="LT" />);
    fireEvent.change(screen.getByLabelText("Business name"), {
      target: { value: " Kepykla UAB " },
    });
    fireEvent.change(screen.getByLabelText("Country"), { target: { value: "FR" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/owner/setup/location"));
    expect(bodyOf(fetchMock.mock.calls[0] as unknown[])).toEqual({
      name: "Kepykla UAB",
      country: "FR",
    });
  });

  it("requires a name", () => {
    const fetchMock = mockApi();
    renderWithIntl(<BusinessForm defaultCountry="LT" />);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText("Enter your business name.")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
