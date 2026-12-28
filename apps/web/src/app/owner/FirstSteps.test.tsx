import { act, screen } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, refresh, renderWithIntl } from "../../../test/render";
import { FirstSteps, LOOK_EVERY_MS } from "./FirstSteps";
import type { SetupState } from "./first-steps";

const fresh: SetupState = {
  standPrintedAt: null,
  tablets: 0,
  testOrderReady: false,
  liveAt: null,
};
const taken = { ...fresh, standPrintedAt: "2026-12-28T10:00:00Z" };
const render = (initial: SetupState) =>
  renderWithIntl(<FirstSteps branchId="b1" initial={initial} />);
const links = () => screen.getAllByRole("link").map((a) => a.getAttribute("href"));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  refresh.mockClear();
});

describe("before the first customer", () => {
  it("shows the three things, each open at once and in any order", async () => {
    const { container } = render(fresh);
    expect(screen.getByRole("status").textContent).toBe("0 of 3 done");
    expect(links()).toEqual([
      "/owner/locations/b1/stand",
      "/owner/tablet?location=b1",
      "/owner/test?location=b1",
    ]);
    expect((await axe(container)).violations).toEqual([]);
  });

  it("what is done leaves the list", () => {
    render(taken);
    expect(screen.getByRole("status").textContent).toBe("1 of 3 done");
    expect(links()).toEqual(["/owner/tablet?location=b1", "/owner/test?location=b1"]);
  });

  it("sees what was done on another device, and makes room for the day once all is done", async () => {
    vi.useFakeTimers();
    const fetchMock = mockApi(
      { status: 200, body: { ...taken, tablets: 1 } },
      { status: 500, body: {} },
      {
        status: 200,
        body: { ...taken, tablets: 1, testOrderReady: true, liveAt: "2026-12-28T11:00:00Z" },
      },
    );
    render(taken);
    const pass = () => act(async () => vi.advanceTimersByTimeAsync(LOOK_EVERY_MS));
    await pass();
    expect(links()).toEqual(["/owner/test?location=b1"]);
    // No answer: nothing is said to be done or undone
    await pass();
    expect(screen.getByRole("status").textContent).toBe("2 of 3 done");
    expect(refresh).not.toHaveBeenCalled();
    await pass();
    expect(refresh).toHaveBeenCalled();
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toContain("/v1/branches/b1/setup");
  });
});
