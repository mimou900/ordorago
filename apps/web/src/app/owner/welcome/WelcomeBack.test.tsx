import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { axe } from "vitest-axe";
import { bodyOf, mockApi, push, renderWithIntl } from "../../../../test/render";
import { WelcomeBack } from "./WelcomeBack";

beforeEach(() => push.mockClear());

it("starts on Free, or as the new owner", async () => {
  for (const [button, as] of [
    ["Start on Free", "free"],
    ["I’m the new owner", "new-owner"],
  ] as const) {
    push.mockClear();
    const fetchMock = mockApi();
    const { unmount, container } = renderWithIntl(<WelcomeBack orgId="o1" />);
    expect((await axe(container)).violations).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: button }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/owner"));
    const call = fetchMock.mock.calls[0] as unknown[];
    expect(String(call[0])).toContain("/v1/organizations/o1/start");
    expect(bodyOf(call)).toEqual({ as });
    unmount();
  }
});

it("says so when it did not work, and can be tried again", async () => {
  mockApi({ status: 500, body: { code: "internal" } });
  renderWithIntl(<WelcomeBack orgId="o1" />);
  fireEvent.click(screen.getByRole("button", { name: "Start on Free" }));
  expect(await screen.findByText("That didn’t work. Try again.")).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Start on Free" }).disabled).toBe(
    false,
  );
  expect(push).not.toHaveBeenCalled();
});
