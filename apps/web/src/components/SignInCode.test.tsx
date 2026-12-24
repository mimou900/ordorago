import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bodyOf, mockApi, renderWithIntl } from "../../test/render";
import { codeDigits } from "./Digits";
import { CodeForm } from "./SignInCode";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const field = () => screen.getByLabelText("6-digit code") as HTMLInputElement;
const typeCode = (value: string) => fireEvent.change(field(), { target: { value } });

describe("codeDigits", () => {
  it.each([
    ["123456", "123456"],
    ["123 456", "123456"],
    ["123-456", "123456"],
    [" 1 2 3 4 5 6 7", "123456"],
    ["abc", ""],
  ])("%j → %j", (input, expected) => {
    expect(codeDigits(input)).toBe(expected);
  });
});

describe("CodeForm", () => {
  it("does nothing before six digits, then checks the code once", async () => {
    const onSignedIn = vi.fn();
    const fetchMock = mockApi({ status: 200, body: { status: true } });
    renderWithIntl(<CodeForm email="anna@kepykla.lt" onSignedIn={onSignedIn} />);
    typeCode("12345");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(field().value).toBe("12345");
    typeCode("123456");
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(bodyOf(fetchMock.mock.calls[0] as unknown[])).toEqual({
      email: "anna@kepykla.lt",
      code: "123456",
    });
  });

  it("shows each digit in its own box, and Next goes back to the field until all six are there", () => {
    const fetchMock = mockApi();
    const { container } = renderWithIntl(<CodeForm email="a@b.lt" onSignedIn={vi.fn()} />);
    typeCode("482");
    const boxes = [...container.querySelectorAll(".digits b")];
    expect(boxes.map((b) => b.textContent)).toEqual(["4", "8", "2", "", "", ""]);
    field().blur();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(document.activeElement).toBe(field());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a wrong code says so, empties the field and lets the next try through", async () => {
    const onSignedIn = vi.fn();
    mockApi(
      { status: 400, body: { code: "code_invalid", message: "x" } },
      { status: 200, body: { status: true } },
    );
    renderWithIntl(<CodeForm email="anna@kepykla.lt" onSignedIn={onSignedIn} />);
    typeCode("111111");
    expect((await screen.findByRole("alert")).textContent).toMatch(/isn't right/);
    expect(field().value).toBe("");
    expect(field().getAttribute("aria-invalid")).toBe("true");
    typeCode("222222");
    await waitFor(() => expect(onSignedIn).toHaveBeenCalled());
  });

  it.each([
    ["code_expired", /has expired/],
    ["code_attempts", /Too many wrong tries/],
  ])("%s: the field stops and 'Send a new code' is offered at once", async (code, text) => {
    mockApi({ status: 400, body: { code, message: "x" } });
    renderWithIntl(<CodeForm email="anna@kepykla.lt" onSignedIn={vi.fn()} />);
    typeCode("111111");
    expect((await screen.findByRole("alert")).textContent).toMatch(text);
    expect(field().disabled).toBe(true);
    const resend = screen.getByRole("button", { name: "Send a new code" }) as HTMLButtonElement;
    expect(resend.disabled).toBe(false);
  });

  it("too many checks (429) asks to wait, and the same code may be tried again", async () => {
    const onSignedIn = vi.fn();
    mockApi(
      { status: 429, body: { code: "rate_limited", message: "x" } },
      { status: 200, body: { status: true } },
    );
    renderWithIntl(<CodeForm email="anna@kepykla.lt" onSignedIn={onSignedIn} />);
    typeCode("123456");
    expect((await screen.findByRole("alert")).textContent).toMatch(/Wait a few minutes/);
    fireEvent.submit(field().closest("form") as HTMLFormElement);
    await waitFor(() => expect(onSignedIn).toHaveBeenCalled());
  });

  it("'Send a new code' waits 30 seconds, then sends to the same address", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const fetchMock = mockApi({ status: 200, body: { status: true } });
    renderWithIntl(<CodeForm email="anna@kepykla.lt" onSignedIn={vi.fn()} />);
    const waiting = screen.getByRole("button", { name: /Send a new code in 30 s/ });
    expect((waiting as HTMLButtonElement).disabled).toBe(true);
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    const resend = screen.getByRole("button", { name: "Send a new code" });
    fireEvent.click(resend);
    vi.useRealTimers();
    expect(await screen.findByText(/A new code is on its way/)).toBeTruthy();
    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(url).toContain("/v1/auth/sign-in/send-code");
    expect(bodyOf(fetchMock.mock.calls[0] as unknown[])).toEqual({ email: "anna@kepykla.lt" });
  });
});
