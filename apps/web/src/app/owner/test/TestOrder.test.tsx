import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, renderWithIntl } from "../../../../test/render";
import { draw } from "@/owner/look";
import { LOOK_EVERY_MS, TestOrder, followed } from "./TestOrder";

const order = (status: "WAITING" | "READY", pending: string | null = null, id = "o1") => ({
  id,
  number: "34",
  status,
  readyPendingUntil: pending,
});
const open = (...body: ReturnType<typeof order>[]) => ({ status: 200, body });
const render = () =>
  renderWithIntl(
    <TestOrder
      branchId="b1"
      counterCode="demqr234"
      number="34"
      settingUp
      look={draw({ foodKind: "sushi", also: [], dish: null, tint: null })}
      name="Mori Sushi"
    />,
  );
const pass = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));
const url = (call: unknown) => String((call as unknown[])[0]);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the test order", () => {
  it("goes from the scan to the ring with a real order", async () => {
    vi.useFakeTimers();
    const assign = vi.fn();
    vi.stubGlobal("location", { assign });
    const fetchMock = mockApi(
      open(),
      open(order("WAITING")),
      { status: 202, body: order("WAITING", "2026-12-25T10:00:03Z") },
      open(order("READY")),
      { status: 200, body: {} },
    );
    render();
    await pass(1);
    expect(screen.getByRole("heading", { name: "Try it with your phone" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Only this device/ }).getAttribute("href")).toBe(
      "/r/demqr234",
    );
    expect(document.querySelector("[aria-current=step]")?.textContent).toBe("Scan");
    await pass(LOOK_EVERY_MS);
    expect(screen.getByRole("heading", { name: "Now press READY" })).toBeTruthy();
    expect(document.querySelector("[aria-current=step]")?.textContent).toBe("READY");
    fireEvent.click(screen.getByRole("button", { name: "READY" }));
    await pass(1);
    expect(url(fetchMock.mock.calls[2])).toContain("/v1/orders/o1/ready");
    // Inside the 3-second window nobody has been told: it does not ring yet
    expect(screen.queryByRole("heading", { name: "It rings!" })).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "READY" }).disabled).toBe(true);
    await pass(LOOK_EVERY_MS);
    expect(screen.getByRole("heading", { name: "It rings!" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open my restaurant" }));
    await pass(1);
    expect(url(fetchMock.mock.calls[4])).toContain("/v1/branches/b1/live");
    expect(assign).toHaveBeenCalledWith("/owner");
  });

  it("follows one order, and keeps it once it rang", () => {
    const first = order("WAITING");
    const later = order("WAITING", null, "o2");
    expect(followed([], null)).toBeNull();
    expect(followed([first, later], null)?.id).toBe("o2");
    expect(followed([first, later], first)?.id).toBe("o1");
    expect(followed([], order("READY"))?.status).toBe("READY");
    expect(followed([later], first)?.id).toBe("o2");
  });

  it("says when READY did not go through, and lets them press again", async () => {
    mockApi(open(order("WAITING")), { status: 500, body: {} }, open(order("WAITING")));
    render();
    fireEvent.click(await screen.findByRole("button", { name: "READY" }));
    expect((await screen.findByRole("alert")).textContent).toContain("didn't save");
    await waitFor(() =>
      expect(screen.getByRole<HTMLButtonElement>("button", { name: "READY" }).disabled).toBe(false),
    );
  });

  it("has no accessibility violations", async () => {
    mockApi(open(order("READY")));
    const { container } = render();
    await screen.findByRole("heading", { name: "It rings!" });
    expect((await axe(container)).violations).toEqual([]);
  });
});
