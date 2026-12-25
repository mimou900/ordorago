import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, refresh, renderWithIntl } from "../../../test/render";
import { POLL_MS, SetupGuide, stepStates, type SetupState } from "./SetupGuide";

const fresh: SetupState = {
  reviewStatus: "pending",
  standPrintedAt: null,
  tablets: 0,
  testOrderReady: false,
  liveAt: null,
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  refresh.mockClear();
});

const render = (initial: SetupState) =>
  renderWithIntl(
    <SetupGuide orgName="Kepykla" branch={{ id: "b1", name: "Vilnius" }} initial={initial} />,
  );

/** The step whose title is `title`, as a list item. */
const step = (title: string) => screen.getByText(title).closest("li") as HTMLElement;

describe("stepStates", () => {
  it("while pending: the stand is next, the rest waits for our check", () => {
    expect(stepStates(fresh)).toEqual({
      business: "done",
      location: "done",
      stand: "now",
      tablet: "locked",
      test: "locked",
      live: "locked",
    });
  });

  it("once approved, every step opens in order", () => {
    expect(stepStates({ ...fresh, reviewStatus: "approved" })).toMatchObject({
      stand: "now",
      tablet: "todo",
      test: "todo",
      live: "todo",
    });
    expect(
      stepStates({
        ...fresh,
        reviewStatus: "approved",
        standPrintedAt: "2026-12-15T10:00:00Z",
        tablets: 1,
      }),
    ).toMatchObject({ stand: "done", tablet: "done", test: "now", live: "todo" });
  });

  it("a step done out of order still counts", () => {
    expect(stepStates({ ...fresh, reviewStatus: "approved", tablets: 2 })).toMatchObject({
      stand: "now",
      tablet: "done",
      test: "todo",
    });
  });
});

describe("the setup guide", () => {
  it("shows real progress, the check, and why steps are locked", async () => {
    const { container } = render(fresh);
    expect(screen.getByRole("heading", { level: 1, name: "Set up Kepykla" })).toBeTruthy();
    expect(screen.getByText("2 of 6 done")).toBeTruthy();
    expect(screen.getByText("We're checking your restaurant")).toBeTruthy();
    expect(step("Print the QR stand").getAttribute("aria-current")).toBe("step");
    expect(step("Set up the staff tablet").textContent).toContain(
      "Opens once we've checked your restaurant.",
    );
    expect(screen.getAllByRole("img", { name: "Not yet" })).toHaveLength(3);
    expect(screen.getByRole("link", { name: "Open the QR stand" }).getAttribute("href")).toBe(
      "/owner/locations/b1/stand",
    );
    // No tablet link while we check
    expect(screen.queryByRole("link", { name: "Connect the tablet" })).toBeNull();
    expect((await axe(container)).violations).toEqual([]);
  });

  it('"I\'ve printed it" marks the stand and moves on', async () => {
    const fetchMock = mockApi(
      { status: 200, body: {} },
      { status: 200, body: { ...fresh, reviewStatus: "approved", standPrintedAt: "x" } },
    );
    render({ ...fresh, reviewStatus: "approved" });
    fireEvent.click(screen.getByRole("button", { name: "I've printed it" }));
    await waitFor(() => expect(screen.getByText("3 of 6 done")).toBeTruthy());
    expect(String((fetchMock.mock.calls[0] as unknown[] | undefined)?.[0])).toContain(
      "/v1/branches/b1/stand-printed",
    );
    expect(step("Set up the staff tablet").getAttribute("aria-current")).toBe("step");
    expect(screen.getByRole("link", { name: "Connect the tablet" }).getAttribute("href")).toBe(
      "/owner/tablet?location=b1",
    );
  });

  it("waits for the test order by asking again every 10 s, and when the page comes back", async () => {
    vi.useFakeTimers();
    const ready = {
      status: 200,
      body: {
        ...fresh,
        reviewStatus: "approved",
        standPrintedAt: "x",
        tablets: 1,
        testOrderReady: true,
      },
    };
    const fetchMock = mockApi(
      {
        status: 200,
        body: { ...fresh, reviewStatus: "approved", standPrintedAt: "x", tablets: 1 },
      },
      ready,
    );
    render({ ...fresh, reviewStatus: "approved", standPrintedAt: "x", tablets: 1 });
    expect(screen.getByText("Waiting for your test order…")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Start the test order" }).getAttribute("href")).toBe(
      "/owner/test?location=b1",
    );
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Your test order rang")).toBeTruthy();
    expect(step("Go live").getAttribute("aria-current")).toBe("step");
    // Not waiting any more: no more asking
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS * 3);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('"We\'re live" ends the guide', async () => {
    const fetchMock = mockApi({ status: 200, body: {} });
    render({
      ...fresh,
      reviewStatus: "approved",
      standPrintedAt: "x",
      tablets: 1,
      testOrderReady: true,
    });
    fireEvent.click(screen.getByRole("button", { name: "We're live" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(String((fetchMock.mock.calls[0] as unknown[] | undefined)?.[0])).toContain(
      "/v1/branches/b1/live",
    );
  });

  it("says when a step could not be saved", async () => {
    mockApi({ status: 500, body: {} });
    render({ ...fresh, reviewStatus: "approved" });
    fireEvent.click(screen.getByRole("button", { name: "I've printed it" }));
    expect(
      await screen.findByText("That didn't save. Check your connection and try again."),
    ).toBeTruthy();
  });
});
