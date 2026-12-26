import { fireEvent, screen, waitFor } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bodyOf, mockApi, renderWithIntl } from "../../../../../test/render";
import { newPin } from "./pin";
import { StaffPins } from "./StaffPins";

afterEach(() => vi.unstubAllGlobals());

const BRANCH = "b0000000-0000-4000-8000-000000000001";
const render = () => renderWithIntl(<StaffPins branchId={BRANCH} timeZone="Europe/Vilnius" />);
const TEAM = {
  people: [
    { id: "u1", name: "Ona", role: "owner" },
    { id: "u2", name: "Tomas", role: "manager" },
  ],
  staff: [{ id: "p1", displayName: "Ieva" }],
  lastCancelled: { name: "Ieva", number: "31", at: "2026-12-24T10:42:00Z" },
};
const team = { status: 200, body: TEAM };
/** The PIN on the screen, read as a screen reader does. */
const shownPin = () => screen.getByText(/^PIN: /).textContent?.replace(/\D/g, "");

describe("my team", () => {
  it("lists everyone with their role, and who cancelled last, in the location's time", async () => {
    mockApi(team);
    const { container } = render();
    expect(await screen.findByText("Ona")).toBeTruthy();
    expect(screen.getByText("Manager")).toBeTruthy();
    expect(screen.getByText(/Ieva cancelled 31 · 12:42$/)).toBeTruthy();
    // Owners and managers sign in with their email: no PIN to renew or remove here
    expect(screen.getAllByRole("button", { name: /^New PIN for/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "+ Add someone" }));
    expect((await axe(container)).violations).toEqual([]);
  });

  it("still adds and removes people on a server from before this page", async () => {
    const fetchMock = mockApi(
      { status: 404, body: { code: "not_found" } },
      { status: 200, body: TEAM.staff },
      { status: 200, body: {} },
    );
    render();
    expect(await screen.findByText("Ieva")).toBeTruthy();
    expect(String((fetchMock.mock.calls[1] as unknown[])[0])).toContain(
      `/v1/branches/${BRANCH}/staff-pins`,
    );
    // It can neither replace a PIN nor bring someone back
    expect(screen.queryByRole("button", { name: /^New PIN for/ })).toBeNull();
    expect(screen.getByRole("button", { name: "+ Add someone" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove Ieva" }));
    await waitFor(() => expect(screen.queryByText("Ieva")).toBeNull());
    expect(screen.queryByRole("button", { name: /Undo/ })).toBeNull();
  });

  it("makes the PIN, shows it before Save and never after", async () => {
    const fetchMock = mockApi(team, { status: 201, body: { id: "p2", displayName: "Lukas" } });
    render();
    fireEvent.click(await screen.findByRole("button", { name: "+ Add someone" }));
    const pin = shownPin();
    expect(pin).toMatch(/^\d{4}$/);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Enter a name.")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: " Lukas " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Lukas")).toBeTruthy();
    expect(bodyOf(fetchMock.mock.calls[1] as unknown[])).toEqual({ displayName: "Lukas", pin });
    expect(screen.queryByText(/^PIN: /)).toBeNull();
  });

  it("shows another PIN when a colleague already has that one", async () => {
    mockApi(team, { status: 409, body: { code: "pin_taken", message: "" } });
    render();
    fireEvent.click(await screen.findByRole("button", { name: "+ Add someone" }));
    const pin = shownPin();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Lukas" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Here is another one/)).toBeTruthy();
    expect(shownPin()).not.toBe(pin);
  });

  it("gives someone a new PIN, keeping their name", async () => {
    const fresh = { id: "p9", displayName: "Ieva" };
    const fetchMock = mockApi(team, { status: 200, body: fresh }, { status: 204 });
    render();
    fireEvent.click(await screen.findByRole("button", { name: "New PIN for Ieva" }));
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Ieva");
    const pin = shownPin();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Ieva’s PIN is saved.")).toBeTruthy();
    expect(String((fetchMock.mock.calls[1] as unknown[])[0])).toContain("/v1/staff-pins/p1/pin");
    expect(bodyOf(fetchMock.mock.calls[1] as unknown[])).toEqual({ pin });
    // From now on the new entry is the one that counts
    fireEvent.click(screen.getByRole("button", { name: "Remove Ieva" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(String((fetchMock.mock.calls[2] as unknown[])[0])).toContain("/v1/staff-pins/p9/remove");
  });

  it("removes without a dialog, and can undo it", async () => {
    const fetchMock = mockApi(team, { status: 204 }, { status: 200, body: TEAM.staff[0] }, team);
    render();
    fireEvent.click(await screen.findByRole("button", { name: "Remove Ieva" }));
    await waitFor(() => expect(screen.queryByText("Ieva")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Undo: Ieva" }));
    expect(await screen.findByText("Ieva")).toBeTruthy();
    expect(String((fetchMock.mock.calls[2] as unknown[])[0])).toContain(
      "/v1/staff-pins/p1/restore",
    );
    expect(screen.queryByRole("button", { name: "Undo: Ieva" })).toBeNull();
  });

  it("says so when the PIN was given away before the undo", async () => {
    mockApi(team, { status: 204 }, { status: 409, body: { code: "pin_taken", message: "" } });
    render();
    fireEvent.click(await screen.findByRole("button", { name: "Remove Ieva" }));
    fireEvent.click(await screen.findByRole("button", { name: "Undo: Ieva" }));
    expect(await screen.findByText(/Someone else has that PIN now/)).toBeTruthy();
  });

  it("staff members are told who can manage the team", async () => {
    mockApi({ status: 403, body: { code: "forbidden", message: "" } });
    render();
    expect(await screen.findByText(/Only an owner or the location’s manager/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "+ Add someone" })).toBeNull();
  });

  it("never makes a PIN that is easy to guess", () => {
    for (let i = 0; i < 2000; i += 1) {
      expect(newPin()).toMatch(/^(?!1234|4321|(\d)\1\1|\d(\d)\2\2)[1-9]\d{3}$/);
    }
  });
});
