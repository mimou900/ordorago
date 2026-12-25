import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { bodyOf, mockApi, push, renderWithIntl } from "../../../../test/render";
import { ChangeLook } from "./ChangeLook";

afterEach(() => {
  vi.unstubAllGlobals();
  push.mockClear();
});
const org = {
  id: "o1",
  name: "Olive",
  look: { foodKind: "pizza", also: [], dish: null, tint: null },
} as const;

it("marks the look they have, saves the new one and goes home", async () => {
  const fetchMock = mockApi({ status: 200, body: {} });
  renderWithIntl(<ChangeLook org={org} />);
  expect(screen.getByRole("button", { name: "Pizza", pressed: true })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Sushi" }));
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  await waitFor(() => expect(push).toHaveBeenCalledWith("/owner"));
  const call = fetchMock.mock.calls[0] as unknown[];
  expect(String(call[0])).toMatch(/\/v1\/organizations\/o1$/);
  expect(bodyOf(call)).toEqual({
    look: { foodKind: "pizza", also: ["sushi"], dish: null, tint: null },
  });
});

it("says so when it didn't save, and stays", async () => {
  mockApi({ status: 500 });
  renderWithIntl(<ChangeLook org={org} />);
  fireEvent.click(screen.getByRole("button", { name: "Sushi" }));
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect((await screen.findByRole("alert")).textContent).toContain("That didn't save");
  expect(push).not.toHaveBeenCalled();
});
