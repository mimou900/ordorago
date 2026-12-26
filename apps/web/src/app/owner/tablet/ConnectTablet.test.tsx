import { act, fireEvent, screen } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bodyOf, mockApi, renderWithIntl } from "../../../../test/render";
import { draw } from "@/owner/look";
import { putOffFrom } from "../put-off";
import { ConnectTablet } from "./ConnectTablet";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const render = (settingUp = true) =>
  renderWithIntl(
    <ConnectTablet
      branchId="b1"
      settingUp={settingUp}
      afterLater="/owner/test?location=b1"
      look={draw({ foodKind: "kebab", also: [], dish: null, tint: null })}
      name="Kebabinė Užupis"
      address="https://ordorago.com/tablet"
    />,
  );
const cookie = (name: string) =>
  document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);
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
    expect(screen.getByRole("img", { name: "Step 5 of 6" })).toBeTruthy();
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

  it("lets them use this device, or do it later", async () => {
    mockApi(devices(), code("724186"));
    render();
    await screen.findByText("724 186");
    // Their own device: they stay signed in, and come back to setting up
    expect(screen.getByRole("link", { name: "Use this device" }).getAttribute("href")).toBe(
      "/staff/setup?mine&location=b1&then=owner",
    );
    // Later means the next step, and the guide remembers it
    const wait = screen.getByRole("link", { name: "I’ll do this later" });
    expect(wait.getAttribute("href")).toBe("/owner/test?location=b1");
    wait.addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(wait);
    expect(putOffFrom("b1", cookie)).toEqual(["tablet"]);
  });

  it("takes a new code by itself when the old one has ended", async () => {
    vi.useFakeTimers();
    mockApi(devices(), code("724186", 0.02), code("905512"));
    render(false);
    await act(async () => vi.advanceTimersByTimeAsync(10));
    expect(screen.getByText("724 186")).toBeTruthy();
    await act(async () => vi.advanceTimersByTimeAsync(1_300));
    expect(screen.getByText("905 512")).toBeTruthy();
    expect(screen.queryByRole("img", { name: /^Step/ })).toBeNull();
  });

  it("offers to try again when no code came", async () => {
    mockApi(devices(), { status: 500, body: {} }, code("724186"));
    render();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("724 186")).toBeTruthy();
  });
});
