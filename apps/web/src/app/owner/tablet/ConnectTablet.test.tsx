import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bodyOf, mockApi, renderWithIntl } from "../../../../test/render";
import { draw } from "@/owner/look";
import { ConnectTablet } from "./ConnectTablet";

const assign = vi.fn();
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  assign.mockClear();
});
const render = (settingUp = true) =>
  renderWithIntl(
    <ConnectTablet
      branchId="b1"
      settingUp={settingUp}
      look={draw({ foodKind: "kebab", dish: null, tint: null })}
      name="Kebabinė Užupis"
      address="https://ordorago.com/tablet"
    />,
  );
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
    expect(screen.getByText("ordorago.com/tablet")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Step 5 of 6" })).toBeTruthy();
    expect(bodyOf(fetchMock.mock.calls[1] as unknown[])).toEqual({ name: "Tablet", mode: "queue" });
    expect((await axe(container)).violations).toEqual([]);
  });

  it("sends the tablet to sign in by email when the server has no codes yet", async () => {
    vi.stubGlobal("location", { assign });
    mockApi(devices("old"), { status: 404, body: { code: "not_found" } }, devices("old", "new"));
    const { container } = render();
    expect(await screen.findByText("ordorago.com/staff/setup")).toBeTruthy();
    expect(screen.getByText(/sign in with your email/)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect((await axe(container)).violations).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Tablet connected" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/owner"));
  });

  it("moves on only once a new tablet is really there", async () => {
    vi.stubGlobal("location", { assign });
    mockApi(devices("old"), code("724186"), devices("old"), devices("old", "new"));
    render();
    await screen.findByText("724 186");
    fireEvent.click(screen.getByRole("button", { name: "Tablet connected" }));
    expect(await screen.findByText(/No tablet yet/)).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Tablet connected" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/owner"));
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
