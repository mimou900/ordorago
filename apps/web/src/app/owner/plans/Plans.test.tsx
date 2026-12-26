import { fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { draw } from "@/owner/look";
import { bodyOf, mockApi, push, renderWithIntl } from "../../../../test/render";
import { MyPlan, type Billing } from "./MyPlan";
import { Plans } from "./Plans";

it("shows what each choice costs, and that nothing can be paid yet", async () => {
  const { container } = renderWithIntl(
    <Plans name="Kebabas Jonas" look={draw(null)} starts="23 January" orgId="o1" billing={null} />,
  );
  expect((await axe(container)).violations).toEqual([]);
  expect(screen.getByText("23 January", { exact: false })).toBeTruthy();
  expect(screen.getByText("24 months")).toBeTruthy();
  expect(screen.getAllByText("+3 months free")).toHaveLength(2);
  fireEvent.click(screen.getByRole("radio", { name: "Monthly" }));
  expect(screen.getByText("Plus €290 once for the design")).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: /Multi-branch/ }));
  expect(screen.getByText("Then €35 a month")).toBeTruthy();
  expect(screen.queryByText(/for the design/)).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
});

const assign = vi.fn();
afterEach(() => {
  vi.unstubAllGlobals();
  push.mockClear();
  assign.mockClear();
});
const billing: Billing = {
  ready: true,
  freeDays: true,
  chosen: null,
  card: null,
  paying: false,
  paymentFailed: false,
  cancelled: false,
  periodEndsAt: null,
};

describe("choosing a plan while signing up", () => {
  const show = (over: Partial<Billing> = {}) =>
    renderWithIntl(
      <Plans
        name="Kebabas Jonas"
        look={draw(null)}
        starts={null}
        orgId="o1"
        billing={{ ...billing, ...over }}
        next="/owner/setup/location"
      />,
    );

  it("nothing today, the first payment in full, then Stripe's page for the card", async () => {
    vi.stubGlobal("location", { ...window.location, assign });
    const fetchMock = mockApi({ status: 200, body: { url: "https://checkout.stripe.com/x" } });
    const { container } = show();
    fireEvent.click(screen.getByRole("radio", { name: "Monthly" }));
    // The first payment has the design in it: 99 + 290
    expect(screen.getByText("€389 after your 30 free days")).toBeTruthy();
    expect(screen.getByText("Includes €290 once for the design")).toBeTruthy();
    expect(screen.getByText("Then €99 a month")).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Add my card, €0 today" }));
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith("https://checkout.stripe.com/x"));
    expect(bodyOf(fetchMock.mock.calls[0] as unknown[])).toEqual({
      plan: "own",
      term: "month",
      freeDays: true,
    });
    expect(
      screen.getByRole("link", { name: "Start free without a card" }).getAttribute("href"),
    ).toBe("/owner/setup/location");
  });

  it("the free days come before any price (decision 80)", () => {
    show();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Start free for 30 days");
    // Every plan starts at nothing, with the later price under it
    expect(screen.getAllByText("for 30 days")).toHaveLength(3);
    expect(screen.getAllByText("€0")).toHaveLength(4);
    const pro = screen.getByRole("radio", { name: /^Pro/ }).closest("label");
    expect(pro?.textContent).toContain("Save 51%");
    expect(pro?.textContent).toContain("€19 a month");
  });

  it("once the free days run, says until when", () => {
    renderWithIntl(
      <Plans name="Jonas" look={draw(null)} starts="23 January" orgId="o1" billing={billing} />,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Free until 23 January");
    expect(screen.getAllByText("until 23 January")).toHaveLength(3);
  });

  it("before cards open, the choice is kept and signing up goes on", async () => {
    mockApi({ status: 200, body: { url: null } });
    show({ ready: false });
    // Free first here too, though no card can be given yet
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Start free for 30 days");
    expect(screen.getByText(/No card needed/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start my 30 free days" }));
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/owner/setup/location"));
  });

  it("no free days left: says pay, not free", () => {
    show({ freeDays: false });
    expect(screen.getByRole("button", { name: "Pay by card" })).toBeTruthy();
    expect(screen.queryByText("€0")).toBeNull();
  });

  it("says so when it didn't work", async () => {
    mockApi({ status: 502 });
    show();
    fireEvent.click(screen.getByRole("button", { name: "Add my card, €0 today" }));
    expect((await screen.findByRole("alert")).textContent).toContain("didn’t work");
  });
});

describe("the plan they have", () => {
  const show = (over: Partial<Billing> = {}, date: string | null = null, added = false) =>
    renderWithIntl(
      <MyPlan
        orgId="o1"
        name="Olive"
        look={draw(null)}
        billing={{
          ...billing,
          chosen: { plan: "pro", term: "year" },
          card: { brand: "visa", last4: "4242" },
          ...over,
        }}
        date={date}
        added={added}
        next="/owner"
      />,
    );

  it("the card is saved, nothing is charged", async () => {
    const { container } = show({}, null, true);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Card saved");
    expect(screen.getByText(/Nothing is charged today/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go on" })).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
  });

  it("cancelling asks once, inside the page", async () => {
    const fetchMock = mockApi({ status: 200, body: {} });
    show({}, "23 January");
    expect(screen.getByText("First payment on 23 January")).toBeTruthy();
    // The arrow at the top is the way back: no second one at the end
    expect(screen.queryByRole("link", { name: "Go on" })).toBeNull();
    expect(screen.getByRole("button", { name: /Card and invoices.*4242/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel the plan" }));
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Yes, cancel" }));
    await vi.waitFor(() =>
      expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toMatch(/\/o1\/billing\/cancel$/),
    );
  });

  it("a failed payment says orders keep running", () => {
    show({ paying: true, paymentFailed: true }, "23 January");
    expect(screen.getByText(/Your orders keep running/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Change the plan" })).toBeNull();
  });
});
