import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { bodyOf, mockApi, renderWithIntl } from "../../../test/render";
import { Admin } from "./Admin";
import type { Restaurant, ToCheck } from "./types";

const waiting: ToCheck = {
  id: "a1",
  name: "Smash Brothers",
  country: "LT",
  look: null,
  address: "Pilies g. 3, Vilnius",
  websiteUrl: "https://smash.example",
  phone: "+370 600 11111",
  companyNumber: "123456789",
  submittedAt: "2026-12-25T08:00:00Z",
  owners: ["owner@smash.example"],
  earlier: "Smash Bros",
  similar: null,
  newOwner: true,
  fix: [],
};
const open: Restaurant = {
  id: "b1",
  name: "Noodle Box",
  country: "LT",
  look: null,
  phone: null,
  owners: ["owner@noodle.example"],
  plan: "trial",
  daysLeft: 12,
  paused: false,
  branches: 1,
  orders: 40,
  scanned: 2,
  fewScans: true,
  tablets: 1,
};

function show(hash: string) {
  window.location.hash = hash;
  return renderWithIntl(
    <Admin
      toCheck={[waiting]}
      restaurants={[open]}
      health={{ databaseMs: 3, lastOrderAt: null, lastAlertAt: null, alertsOnTime: false }}
      now={Date.parse("2026-12-25T10:00:00Z")}
    />,
  );
}

beforeEach(() => {
  window.scrollTo = vi.fn() as typeof window.scrollTo;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each(["check", "check/a1", "all", "all/b1", "health"])("%s is accessible", async (hash) => {
  const { container } = show(hash);
  expect((await axe(container)).violations).toEqual([]);
});

it("sends a decision only when the time to undo is over", async () => {
  const fetchMock = mockApi();
  vi.useFakeTimers();
  show("check/a1");
  // It had free days before: the main button gives the Free plan, not a second trial
  fireEvent.click(screen.getByRole("button", { name: "Approve on Free" }));
  await act(() => vi.advanceTimersByTimeAsync(7000));
  expect(fetchMock).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(1100));
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const call = fetchMock.mock.calls[0] as unknown as unknown[];
  expect(String(call[0])).toMatch(/organizations\/a1\/decide$/);
  expect(bodyOf(call)).toEqual({
    decision: "approved",
    newOwner: false,
    submittedAt: "2026-12-25T08:00:00Z",
  });
});

it("sends what is waiting when the page is closed, and nothing after an undo", async () => {
  const fetchMock = mockApi();
  vi.useFakeTimers();
  show("check/a1");
  fireEvent.click(screen.getByRole("button", { name: "Refuse" }));
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  await act(() => vi.advanceTimersByTimeAsync(9000));
  expect(fetchMock).not.toHaveBeenCalled();
  fireEvent(window, new Event("hashchange"));
  window.location.hash = "check/a1";
  fireEvent(window, new Event("hashchange"));
  fireEvent.click(screen.getByRole("button", { name: "New owner: 30 free days" }));
  await act(async () => void fireEvent(window, new Event("pagehide")));
  expect(bodyOf(fetchMock.mock.calls[0] as unknown as unknown[])).toEqual({
    decision: "approved",
    newOwner: true,
    submittedAt: "2026-12-25T08:00:00Z",
  });
});

it("offers no undo for what is already on its way, and says when the email did not leave", async () => {
  let answer = (_: Response) => {};
  vi.stubGlobal("fetch", () => new Promise<Response>((done) => (answer = done)));
  vi.useFakeTimers();
  show("check/a1");
  fireEvent.click(screen.getByRole("button", { name: "Refuse" }));
  expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
  await act(() => vi.advanceTimersByTimeAsync(8100));
  expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  await act(async () => answer(new Response(JSON.stringify({ emailed: false }))));
  expect(screen.getByText(/the email did not leave/)).toBeTruthy();
});

it("says when Stripe could not be told", async () => {
  vi.stubGlobal(
    "fetch",
    async () => new Response(JSON.stringify({ emailed: true, settled: false })),
  );
  vi.useFakeTimers();
  show("check/a1");
  fireEvent.click(screen.getByRole("button", { name: "Refuse" }));
  await act(() => vi.advanceTimersByTimeAsync(8100));
  expect(screen.getByText(/Stripe was not told/)).toBeTruthy();
});

it("says so when it could not be saved", async () => {
  mockApi({ status: 500 });
  vi.useFakeTimers();
  show("all/b1");
  fireEvent.click(screen.getByRole("button", { name: "Pause this restaurant" }));
  await act(() => vi.advanceTimersByTimeAsync(8100));
  expect(screen.getByText("That was not saved. Try again.")).toBeTruthy();
});
