import { fireEvent, screen } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bodyOf, mockApi, renderWithIntl } from "../../../../test/render";
import { InviteFlow } from "./InviteFlow";

afterEach(() => vi.unstubAllGlobals());

const TOKEN = "t".repeat(43);
const invitation = {
  email: "greta@kepykla.lt",
  branchName: "Vilnius Old Town",
  orgName: "Kepykla",
  inviterName: "Anna",
};

describe("invitation page (O6)", () => {
  it("signed in with the invited address: one Accept button, then the locations", async () => {
    const fetchMock = mockApi({ status: 200, body: { branchId: "b1" } });
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign, origin: "http://localhost:3000" });
    const { container } = renderWithIntl(
      <InviteFlow token={TOKEN} invitation={invitation} signedInAs="greta@kepykla.lt" />,
    );
    expect(screen.getByRole("heading", { name: "Manage Vilnius Old Town" })).toBeTruthy();
    expect(
      screen.getByText(/Anna invited greta@kepykla.lt to manage this location at Kepykla/),
    ).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith("/owner"));
    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(url).toContain(`/v1/invitations/${TOKEN}/accept`);
  });

  it("not signed in: a code goes to the invited address and is entered right here", async () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    const fetchMock = mockApi(
      { status: 200, body: { status: true } },
      { status: 200, body: { status: true } },
    );
    renderWithIntl(<InviteFlow token={TOKEN} invitation={invitation} signedInAs={null} />);
    expect(screen.getByRole("heading", { name: "Sign in to accept" })).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in code" }));
    expect(await screen.findByText(/We sent a code to greta@kepykla.lt/)).toBeTruthy();
    expect(bodyOf(fetchMock.mock.calls[0] as unknown[])).toEqual({ email: "greta@kepykla.lt" });
    fireEvent.change(screen.getByLabelText("6-digit code"), { target: { value: "123456" } });
    // Signed in: the page reloads and offers Accept
    await vi.waitFor(() => expect(reload).toHaveBeenCalled());
    expect(bodyOf(fetchMock.mock.calls[1] as unknown[])).toEqual({
      email: "greta@kepykla.lt",
      code: "123456",
    });
  });

  it("signed in as someone else: says so, offers to sign out, never Accept", () => {
    mockApi();
    renderWithIntl(
      <InviteFlow token={TOKEN} invitation={invitation} signedInAs="tomas@kepykla.lt" />,
    );
    expect(screen.getByText(/You're signed in as tomas@kepykla.lt/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
  });

  it("an unusable link says so in one message", () => {
    renderWithIntl(<InviteFlow token={TOKEN} invitation={null} signedInAs={null} />);
    expect(screen.getByRole("heading", { name: "This invitation can't be used" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to sign in" }).getAttribute("href")).toBe(
      "/sign-in",
    );
  });
});
