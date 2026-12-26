import { act, screen } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, refresh, renderWithIntl } from "../../../test/render";
import { TODAY_MS, Today, hourBars, onScreen, type TodayState } from "./Today";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const state = (s: Partial<TodayState> = {}): TodayState => ({
  waiting: [],
  ready: [],
  orders: 0,
  hours: [],
  ...s,
});

describe("today on the owner's home", () => {
  it("shows open orders and the day's count", async () => {
    const { container } = renderWithIntl(
      <Today
        branchId="b1"
        initial={state({ waiting: ["036", "035", "033"], ready: ["034"], orders: 42 })}
      />,
    );
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual(["036Waiting", "035Waiting", "034Ready"]);
    expect(container.querySelector(".shop-today")?.textContent).toBe("42orders today");
    expect((await axe(container)).violations).toEqual([]);
  });

  it("says how many are open on a busy day, not three numbers out of forty", async () => {
    const { container } = renderWithIntl(
      <Today
        branchId="b1"
        initial={state({
          waiting: ["899", "898", "897"],
          ready: ["890"],
          open: { waiting: 38, ready: 6 },
          orders: 1234,
        })}
      />,
    );
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual(["38waiting", "6ready"]);
    expect(container.querySelector(".shop-today")?.textContent).toBe("1,234orders today");
    expect((await axe(container)).violations).toEqual([]);
  });

  it("asks again by itself, and keeps the last numbers when that fails", async () => {
    vi.useFakeTimers();
    mockApi({ status: 200, body: state({ waiting: ["007"], orders: 1 }) }, { status: 500 });
    renderWithIntl(<Today branchId="b1" initial={state()} />);
    expect(screen.getByText("No open orders right now")).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(TODAY_MS));
    expect(screen.getByRole("listitem").textContent).toBe("007Waiting");
    await act(() => vi.advanceTimersByTimeAsync(TODAY_MS));
    expect(screen.getByRole("listitem").textContent).toBe("007Waiting");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("asks the page again when the owner is signed out or no longer has access", async () => {
    vi.useFakeTimers();
    mockApi({ status: 401 });
    renderWithIntl(<Today branchId="b1" initial={state({ waiting: ["007"] })} />);
    await act(() => vi.advanceTimersByTimeAsync(TODAY_MS));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

it("fills three places, and always keeps one for a ready order", () => {
  const numbers = (s: Partial<TodayState>) => onScreen(state(s)).map((o) => o.number);
  expect(numbers({ waiting: ["1", "2", "3"] })).toEqual(["1", "2", "3"]);
  expect(numbers({ waiting: ["1", "2", "3"], ready: ["4", "5"] })).toEqual(["1", "2", "4"]);
  expect(numbers({ waiting: ["1"], ready: ["4", "5"] })).toEqual(["1", "4", "5"]);
  expect(numbers({ ready: ["4", "5", "6"] })).toEqual(["4", "5", "6"]);
});

it("draws quiet hours too, and nothing until there are two hours to compare", () => {
  expect(hourBars([])).toEqual([]);
  expect(hourBars([{ hour: 9, orders: 4 }])).toEqual([]);
  expect(
    hourBars([
      { hour: 11, orders: 2 },
      { hour: 13, orders: 8 },
    ]),
  ).toEqual([
    { hour: 11, share: 0.25, busiest: false },
    { hour: 12, share: 0, busiest: false },
    { hour: 13, share: 1, busiest: true },
  ]);
});
