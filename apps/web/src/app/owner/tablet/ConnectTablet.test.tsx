import { act, fireEvent, screen } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bodyOf, mockApi, renderWithIntl } from "../../../../test/render";
import { draw } from "@/owner/look";
import { ConnectTablet, FirstTablet } from "./ConnectTablet";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const page = {
  branchId: "b1",
  look: draw({ foodKind: "kebab", also: [], dish: null, tint: null }),
  name: "Kebabinė Užupis",
  address: "https://ordorago.com/tablet",
};
const render = (settingUp = true) =>
  renderWithIntl(<ConnectTablet {...page} settingUp={settingUp} />);
const address = (all: string) => (_: string, el: Element | null) =>
  el?.tagName === "BDI" && el.textContent === all;
const later = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const devices = (...ids: string[]) => ({ status: 200, body: ids.map((id) => ({ id })) });
const code = (digits: string, minutes = 10) => ({
  status: 201,
  body: { code: digits, secret: "s".repeat(16), expiresAt: later(minutes) },
});

describe("connect your tablet", () => {
  it("shows where to go and the six digits, with no accessibility violations", async () => {
    const fetchMock = mockApi(devices("old"), code("724186"));
    const { container } = render();
    expect(await screen.findByText("724 186")).toBeTruthy();
    expect(screen.getByText(address("ordorago.com/tablet"))).toBeTruthy();
    expect(bodyOf(fetchMock.mock.calls[1] as unknown[])).toEqual({ name: "Tablet", mode: "queue" });
    expect((await axe(container)).violations).toEqual([]);
  });

  it("sends the tablet to sign in by email when the server has no codes yet", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockApi(devices("old"), { status: 404, body: { code: "not_found" } }, devices("old", "new"));
    const { container } = render();
    expect(await screen.findByText(address("ordorago.com/staff/setup"))).toBeTruthy();
    expect(screen.getByText(/Sign in there with your email/)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect((await axe(container)).violations).toEqual([]);
    await act(async () => vi.advanceTimersByTimeAsync(3_000));
    expect(screen.getByRole("heading", { name: "Screen connected" })).toBeTruthy();
  });

  it("sees a new screen arrive by itself, and never says so before", async () => {
    vi.useFakeTimers();
    mockApi(devices("old"), code("724186"), devices("old"), devices("old", "new"));
    render();
    await act(async () => vi.advanceTimersByTimeAsync(10));
    await act(async () => vi.advanceTimersByTimeAsync(3_000));
    expect(screen.getByText("Waiting for your screen…")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Next" })).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(3_000));
    expect(screen.getByRole("heading", { name: "Screen connected" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Next" }).getAttribute("href")).toBe("/owner");
  });

  it("lets them use this device, or go back and do it another day", async () => {
    mockApi(devices(), code("724186"));
    render();
    await screen.findByText("724 186");
    // Their own device: they stay signed in, and come back to setting up
    expect(screen.getByRole("link", { name: "Use this device" }).getAttribute("href")).toBe(
      "/staff/setup?mine&location=b1&then=owner",
    );
    expect(screen.getByRole("link", { name: "Back" }).getAttribute("href")).toBe("/owner");
  });

  it("takes a new code by itself when the old one has ended", async () => {
    vi.useFakeTimers();
    mockApi(devices(), code("724186", 0.02), code("905512"));
    render(false);
    await act(async () => vi.advanceTimersByTimeAsync(10));
    expect(screen.getByText("724 186")).toBeTruthy();
    await act(async () => vi.advanceTimersByTimeAsync(1_300));
    expect(screen.getByText("905 512")).toBeTruthy();
  });

  it("their first screen where customers scan first: nothing to ask, the code is there", async () => {
    mockApi(devices(), code("724186"));
    renderWithIntl(<FirstTablet {...page} scansFirst />);
    expect(await screen.findByText("724 186")).toBeTruthy();
    expect(screen.queryByRole("radio", { name: /with a letter/ })).toBeNull();
  });

  it("their first screen: asks about the receipt, keeps the answer, then connects", async () => {
    const fetchMock = mockApi({ status: 200, body: {} }, devices(), code("724186"));
    renderWithIntl(<FirstTablet {...page} scansFirst={false} />);
    fireEvent.click(screen.getByRole("radio", { name: /with a letter/ }));
    fireEvent.change(screen.getByLabelText("Number on your last receipt"), {
      target: { value: "A120" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("724 186")).toBeTruthy();
    const kept = fetchMock.mock.calls[0] as unknown[];
    expect(String(kept[0])).toContain("/v1/branches/b1");
    expect(bodyOf(kept)).toEqual({
      settings: { numberFormat: { kind: "prefix", prefix: "A", digits: 3 }, orderQr: "staff" },
    });
  });

  it("offers to try again when no code came", async () => {
    mockApi(devices(), { status: 500, body: {} }, code("724186"));
    render();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("724 186")).toBeTruthy();
  });
});
