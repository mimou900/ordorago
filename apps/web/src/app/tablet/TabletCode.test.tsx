import { fireEvent, screen, waitFor } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bodyOf, mockApi, renderWithIntl } from "../../../test/render";
import { TabletCode } from "./TabletCode";

const assign = vi.fn();
beforeEach(() => {
  vi.stubGlobal("location", { hash: "", pathname: "/tablet", assign });
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
  assign.mockClear();
});
const render = () => renderWithIntl(<TabletCode locales={["en"]} />);
const field = () => screen.getByLabelText("Type your code") as HTMLInputElement;

describe("type your code, on the tablet", () => {
  it("connects by itself at the sixth digit and opens the right screen", async () => {
    const fetchMock = mockApi({ status: 201, body: { key: "k".repeat(43), mode: "queue" } });
    const { container } = render();
    expect((await axe(container)).violations).toEqual([]);
    fireEvent.change(field(), { target: { value: "724 186" } });
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/staff"));
    expect(bodyOf(fetchMock.mock.calls[0] as unknown[])).toEqual({ code: "724186" });
    expect(window.localStorage.getItem("ordorago:device-key")).toBe("k".repeat(43));
  });

  it("says so when the code is wrong, and empties the boxes", async () => {
    mockApi({ status: 404, body: { code: "code_unknown", message: "" } });
    render();
    fireEvent.change(field(), { target: { value: "111222" } });
    expect(await screen.findByText(/That code doesn’t work/)).toBeTruthy();
    expect(field().value).toBe("");
  });

  it("says to wait after too many tries", async () => {
    mockApi({ status: 429, body: { code: "rate_limited", message: "" } });
    render();
    fireEvent.change(field(), { target: { value: "111222" } });
    expect(await screen.findByText(/Too many tries/)).toBeTruthy();
  });

  it("a scanned code fills itself in, leaves the address clean and waits for Next", async () => {
    const secret = "s".repeat(16);
    vi.stubGlobal("location", { hash: `#724186.${secret}`, pathname: "/tablet", assign });
    const replace = vi.spyOn(window.history, "replaceState").mockImplementation(() => undefined);
    const fetchMock = mockApi({ status: 201, body: { key: "k".repeat(43), mode: "counter" } });
    render();
    await waitFor(() => expect(field().value).toBe("724186"));
    expect(replace).toHaveBeenCalledWith(null, "", "/tablet");
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/staff/counter"));
    expect(bodyOf(fetchMock.mock.calls[0] as unknown[])).toEqual({ code: "724186", secret });
    replace.mockRestore();
  });
});
