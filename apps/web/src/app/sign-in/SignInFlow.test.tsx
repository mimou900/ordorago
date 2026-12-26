import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bodyOf, mockApi, renderWithIntl } from "../../../test/render";
import { SignInFlow } from "./SignInFlow";

afterEach(() => vi.unstubAllGlobals());

const typeEmail = (value: string) =>
  fireEvent.change(screen.getByLabelText("Your email"), { target: { value } });
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));
const typeCode = (value: string) =>
  fireEvent.change(screen.getByLabelText("6-digit code"), { target: { value } });

describe("sign in", () => {
  it("has one labelled field, one button, and no accessibility violations", async () => {
    const { container } = renderWithIntl(<SignInFlow locales={["lt", "fr", "en"]} />);
    expect(screen.getByRole("heading", { name: "Let’s get your counter ringing." })).toBeTruthy();
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect((await axe(container)).violations).toEqual([]);
  });

  it("from the website's Start free, the same code is told as creating the account", () => {
    renderWithIntl(<SignInFlow locales={["en"]} start />);
    expect(screen.getByRole("heading", { name: "Let’s get your counter ringing." })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start free for 30 days" })).toBeTruthy();
    const plans = screen.getByRole("link", { name: "See plans, from €19 a month" });
    expect(plans.getAttribute("href")).toBe("/en#pricing");
  });

  it("goes back to the tablet's setup when that is what they came for", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { assign });
    mockApi({ status: 200, body: {} }, { status: 200, body: {} });
    renderWithIntl(<SignInFlow locales={["en"]} next="/staff/setup" />);
    typeEmail("owner@example.com");
    submit();
    await screen.findByLabelText("6-digit code");
    typeCode("123456");
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/staff/setup"));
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

  it("keeps the address through the reload that changes the language, then forgets it", async () => {
    sessionStorage.setItem(
      "ordorago:sign-in",
      JSON.stringify({ email: "anna@kepykla.lt", sentTo: "anna@kepykla.lt" }),
    );
    renderWithIntl(<SignInFlow locales={["en"]} />);
    expect(await screen.findByRole("heading", { name: "Check your email." })).toBeTruthy();
    expect(screen.getByText("anna@kepykla.lt")).toBeTruthy();
    expect(sessionStorage.getItem("ordorago:sign-in")).toBeNull();
  });

  it("never puts the address in the URL, even when pressed before the script is ready", () => {
    const { container } = renderWithIntl(<SignInFlow locales={["en"]} />);
    expect(container.querySelector("form")?.method).toBe("post");
  });

  it("asks for a full email address without calling the API", async () => {
    const fetchMock = mockApi();
    renderWithIntl(<SignInFlow locales={["en"]} />);
    typeEmail("anna@restaurant");
    submit();
    expect(await screen.findByText(/Enter a full email address/)).toBeTruthy();
    expect(screen.getByLabelText("Your email").getAttribute("aria-invalid")).toBe("true");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks for a code, then shows one code field for the address it went to", async () => {
    const fetchMock = mockApi({ status: 200, body: { status: true } });
    const { container } = renderWithIntl(<SignInFlow locales={["en"]} />);
    typeEmail("  anna@kepykla.lt ");
    submit();
    expect(await screen.findByRole("heading", { name: "Check your email." })).toBeTruthy();
    expect(screen.getByText("anna@kepykla.lt")).toBeTruthy();

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://localhost:4000/v1/auth/sign-in/send-code");
    expect(init.credentials).toBe("include");
    expect(bodyOf(fetchMock.mock.calls[0] as unknown[])).toEqual({ email: "anna@kepykla.lt" });
    // The address never goes into the page URL
    expect(window.location.href).not.toContain("anna");

    const field = screen.getByLabelText("6-digit code");
    expect(field.getAttribute("autocomplete")).toBe("one-time-code");
    expect(field.getAttribute("inputmode")).toBe("numeric");
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect((await axe(container)).violations).toEqual([]);
  });

  it("a pasted code with spaces is sent by itself at six digits, then opens /owner", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    const fetchMock = mockApi(
      { status: 200, body: { status: true } },
      { status: 200, body: { status: true } },
    );
    renderWithIntl(<SignInFlow locales={["en"]} />);
    typeEmail("anna@kepykla.lt");
    submit();
    await screen.findByLabelText("6-digit code");
    typeCode("042 917");
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/owner"));
    const [url] = fetchMock.mock.calls[1] as unknown as [string];
    expect(url).toBe("http://localhost:4000/v1/auth/sign-in/verify-code");
    expect(bodyOf(fetchMock.mock.calls[1] as unknown[])).toEqual({
      email: "anna@kepykla.lt",
      code: "042917",
    });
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

  it("'Change address' goes back to the form", async () => {
    mockApi({ status: 200, body: { status: true } });
    renderWithIntl(<SignInFlow locales={["en"]} />);
    typeEmail("anna@kepykla.lt");
    submit();
    await screen.findByRole("heading", { name: "Check your email." });
    fireEvent.click(screen.getByRole("button", { name: "Change address" }));
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Let’s get your counter ringing." })).toBeTruthy(),
    );
  });
});
