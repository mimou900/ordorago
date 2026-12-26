import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { axe } from "vitest-axe";
import { mockApi, renderWithIntl } from "../../../test/render";
import { AccountMenu } from "./AccountMenu";

it("signing out is one tap inside the account button, never on the page itself", async () => {
  const fetchMock = mockApi({ status: 200, body: {} });
  const { container } = renderWithIntl(<AccountMenu name="Olive" planHref="/owner/plan" />);
  expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
  const account = screen.getByRole("button", { name: "My account" });
  fireEvent.click(account);
  expect(account.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByRole("link", { name: "Your plan" }).getAttribute("href")).toBe("/owner/plan");
  expect((await axe(container)).violations).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await waitFor(() =>
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toContain("/v1/auth/sign-out"),
  );
});

it("closes with Escape and with a tap outside", () => {
  renderWithIntl(<AccountMenu name="Olive" />);
  const account = screen.getByRole("button", { name: "My account" });
  fireEvent.click(account);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(account.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(account);
  fireEvent.click(account);
  fireEvent.pointerDown(document.body);
  expect(account.getAttribute("aria-expanded")).toBe("false");
});
