import { fireEvent, screen, waitFor } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bodyOf, mockApi, renderWithIntl } from "../../../../../test/render";
import { StaffPins } from "./StaffPins";

afterEach(() => vi.unstubAllGlobals());

const BRANCH = "b0000000-0000-4000-8000-000000000001";
const render = () => renderWithIntl(<StaffPins branchId={BRANCH} branchName="Vilnius Old Town" />);

describe("staff PINs (S7)", () => {
  it("lists who has a PIN, never the PIN, with no accessibility violations", async () => {
    mockApi({ status: 200, body: [{ id: "p1", displayName: "Anna" }] });
    const { container } = render();
    expect(await screen.findByText("Anna")).toBeTruthy();
    expect(screen.getByText("PIN set")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove Anna's PIN" })).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
  });

  it("checks the name and the 4 digits before calling the API", async () => {
    const fetchMock = mockApi({ status: 200, body: [] });
    render();
    await screen.findByText("No PINs yet.");
    fireEvent.click(screen.getByRole("button", { name: "Add PIN" }));
    expect(await screen.findByText("Enter a name.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Greta" } });
    fireEvent.change(screen.getByLabelText("4-digit PIN"), { target: { value: "48a" } });
    fireEvent.click(screen.getByRole("button", { name: "Add PIN" }));
    expect(await screen.findByText("A PIN is exactly 4 digits.")).toBeTruthy();
    expect(screen.getByLabelText("4-digit PIN").getAttribute("aria-invalid")).toBe("true");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("adds a PIN, and says so in words when someone here already uses it", async () => {
    const fetchMock = mockApi(
      { status: 200, body: [] },
      { status: 409, body: { code: "pin_taken", message: "" } },
      { status: 201, body: { id: "p2", displayName: "Greta" } },
    );
    render();
    await screen.findByText("No PINs yet.");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: " Greta " } });
    fireEvent.change(screen.getByLabelText("4-digit PIN"), { target: { value: "4821" } });
    fireEvent.click(screen.getByRole("button", { name: "Add PIN" }));
    expect(
      await screen.findByText("Someone here already uses this PIN. Choose another."),
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText("4-digit PIN"), { target: { value: "4822" } });
    fireEvent.click(screen.getByRole("button", { name: "Add PIN" }));
    expect(await screen.findByText("Greta")).toBeTruthy();
    expect(bodyOf(fetchMock.mock.calls[2] as unknown[])).toEqual({
      displayName: "Greta",
      pin: "4822",
    });
    // The PIN is cleared once it is saved
    expect((screen.getByLabelText("4-digit PIN") as HTMLInputElement).value).toBe("");
  });

  it("removes a PIN without a dialog", async () => {
    mockApi({ status: 200, body: [{ id: "p1", displayName: "Anna" }] }, { status: 204 });
    render();
    fireEvent.click(await screen.findByRole("button", { name: "Remove Anna's PIN" }));
    await waitFor(() => expect(screen.queryByText("Anna")).toBeNull());
    expect(screen.getByText("Anna's PIN removed.")).toBeTruthy();
  });

  it("staff members are told who can manage PINs", async () => {
    mockApi({ status: 403, body: { code: "forbidden", message: "" } });
    render();
    expect((await screen.findByRole("alert")).textContent).toMatch(
      "Only an owner or the location's manager",
    );
    expect(screen.queryByRole("button", { name: "Add PIN" })).toBeNull();
  });
});
