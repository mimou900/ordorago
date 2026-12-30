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
const render = (first = false) =>
  renderWithIntl(
    <TestOrder
      branchId="b1"
      counterCode="demqr234"
      number="34"
      first={first}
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
    const fetchMock = mockApi(
      open(),
      open(order("WAITING")),
      { status: 202, body: order("WAITING", "2026-12-25T10:00:03Z") },
      open(order("READY")),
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
    const home = screen.getByRole("link", { name: "Open my restaurant" });
    expect(home.getAttribute("href")).toBe("/owner");
  });

  it("scan first: the phone shows a number, they accept it, press READY, and it rings", async () => {
    vi.useFakeTimers();
    const phone = { id: "a1", number: "1", createdAt: "2026-12-25T10:00:00Z" };
    const fetchMock = mockApi(
      open(),
      { status: 200, body: [] },
      open(),
      { status: 200, body: [phone] },
      { status: 201, body: order("WAITING") },
      { status: 202, body: order("WAITING", "2026-12-25T10:00:03Z") },
      open(order("READY")),
      { status: 200, body: [] },
    );
    const { container } = render(true);
    await pass(1);
    expect(screen.getByText(/You get a number, like your customers/)).toBeTruthy();
    expect(document.querySelectorAll(".try-steps li")).toHaveLength(4);
    await pass(LOOK_EVERY_MS);
    expect(screen.getByRole("heading", { name: "Now accept the order" })).toBeTruthy();
    expect(document.querySelector("[aria-current=step]")?.textContent).toBe("Accept");
    fireEvent.click(screen.getByRole("button", { name: "Accept 1" }));
    await pass(1);
    expect(url(fetchMock.mock.calls[4])).toContain("/v1/branches/b1/arrivals/a1/accept");
    fireEvent.click(screen.getByRole("button", { name: "READY" }));
    await pass(LOOK_EVERY_MS);
    expect(screen.getByRole("heading", { name: "It rings!" })).toBeTruthy();
    vi.useRealTimers();
    expect((await axe(container)).violations).toEqual([]);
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
