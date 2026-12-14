import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bodyOf, mockApi, renderWithIntl } from "../../../test/render";
import { SignInFlow } from "./SignInFlow";

afterEach(() => vi.unstubAllGlobals());

const typeEmail = (value: string) =>
  fireEvent.change(screen.getByLabelText("Email address"), { target: { value } });
const submit = () =>
  fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in link" }));

describe("sign in", () => {
  it("has one labelled field, one button, and no accessibility violations", async () => {
    const { container } = renderWithIntl(<SignInFlow locales={["lt", "fr", "en"]} />);
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeTruthy();
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect((await axe(container)).violations).toEqual([]);
  });

  it("from the website's Start free, the same link is told as creating the account", () => {
    renderWithIntl(<SignInFlow locales={["en"]} start />);
    expect(screen.getByRole("heading", { name: "Create your restaurant's account" })).toBeTruthy();
    expect(screen.getByText(/Your first 30 days of Pro are free/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Email me a sign-in link" })).toBeTruthy();
  });

  it("shows the compact language button with an accessible name", () => {
    renderWithIntl(<SignInFlow locales={["lt", "fr", "en"]} />);
    const button = screen.getByRole("button", { name: "Language: English" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    // Each language in its own language, the current one marked
    const menu = document.getElementById(button.getAttribute("aria-controls") ?? "");
    if (!menu) throw new Error("the language menu is missing");
    const items = within(menu).getAllByRole("button");
    expect(items).toHaveLength(3);
    expect(items.find((b) => b.getAttribute("aria-current") === "true")?.textContent).toContain(
      "English",
    );
    fireEvent.keyDown(document, { key: "Escape" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("asks for a full email address without calling the API", async () => {
    const fetchMock = mockApi();
    renderWithIntl(<SignInFlow locales={["en"]} />);
    typeEmail("anna@restaurant");
    submit();
    expect(await screen.findByText(/Enter a full email address/)).toBeTruthy();
    expect(screen.getByLabelText("Email address").getAttribute("aria-invalid")).toBe("true");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("requests a link, then shows 'Check your email' with the 15-minute lifetime", async () => {
    const fetchMock = mockApi({ status: 200, body: { status: true } });
    renderWithIntl(<SignInFlow locales={["en"]} />);
    typeEmail("  anna@kepykla.lt ");
    submit();
    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeTruthy();
    expect(screen.getByText("anna@kepykla.lt")).toBeTruthy();
    expect(screen.getByText(/for 15 minutes/)).toBeTruthy();

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://localhost:4000/v1/auth/sign-in/magic-link");
    expect(init.credentials).toBe("include");
    expect(bodyOf(fetchMock.mock.calls[0] as unknown[])).toEqual({
      email: "anna@kepykla.lt",
      callbackURL: `${window.location.origin}/owner`,
    });
    // The address never goes into the page URL
    expect(window.location.href).not.toContain("anna");
  });

  it("explains the per-address limit when the API answers 429", async () => {
    mockApi({ status: 429, body: { code: "rate_limited", message: "x" } });
    renderWithIntl(<SignInFlow locales={["en"]} />);
    typeEmail("anna@kepykla.lt");
    submit();
    expect((await screen.findByRole("alert")).textContent).toMatch(/try again in 15 minutes/);
  });

  it("says what to do when the network fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new TypeError("offline"))),
    );
    renderWithIntl(<SignInFlow locales={["en"]} />);
    typeEmail("anna@kepykla.lt");
    submit();
    expect((await screen.findByRole("alert")).textContent).toMatch(/Check your connection/);
  });

  it("'Send a new link' resends, and 'Change address' goes back to the form", async () => {
    const fetchMock = mockApi(
      { status: 200, body: { status: true } },
      { status: 200, body: { status: true } },
    );
    const { container } = renderWithIntl(<SignInFlow locales={["en"]} />);
    typeEmail("anna@kepykla.lt");
    submit();
    await screen.findByRole("heading", { name: "Check your email" });
    expect((await axe(container)).violations).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Send a new link" }));
    expect(await screen.findByText("A new link is on its way.")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole("button", { name: /Change address/ }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Sign in" })).toBeTruthy());
  });
});
