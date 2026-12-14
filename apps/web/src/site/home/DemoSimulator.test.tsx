import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { renderWithIntl } from "../../../test/render";
import { DemoSimulator, UNDO_MS } from "./DemoSimulator";
import { HeroPhone, SCENE_MS } from "./HeroPhone";

vi.mock("@/staff/sound", () => ({
  confirmClick: vi.fn(),
  counterChime: vi.fn(),
  unlockSound: vi.fn(),
}));

const order = (n: string) => screen.queryByRole("listitem", { name: `Order ${n}` });
const card = (n: string) => screen.getByRole("listitem", { name: `Order ${n}` });
const tapReady = () => fireEvent.click(within(card("034")).getByRole("button", { name: "READY" }));

describe("home page demo", () => {
  // axe needs real timers: each test switches to fake ones after its checks
  afterEach(() => vi.useRealTimers());

  it("locked phone: READY is held for undo, then the notification and the lime order card", async () => {
    const { container } = renderWithIntl(<DemoSimulator />);
    expect((await axe(container)).violations).toEqual([]);
    vi.useFakeTimers();
    expect(
      screen.getByRole("button", { name: "Locked in a pocket" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.getByText("Tap READY on order 034.")).toBeTruthy();
    tapReady();
    expect(screen.getByText("3 seconds to undo. The customer hears nothing yet.")).toBeTruthy();
    // Held: the customer is not alerted during the undo window (CLAUDE.md rule 12)
    act(() => vi.advanceTimersByTime(UNDO_MS - 1));
    expect(screen.queryByRole("alert")).toBeNull();

    act(() => vi.advanceTimersByTime(1));
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Order 034 is ready. Collect it at the counter.");
    expect(alert.textContent).toContain("Your order is ready!");
    vi.useRealTimers();
    expect((await axe(container)).violations).toEqual([]);

    fireEvent.click(within(alert).getByRole("button", { name: "I'm coming" }));
    expect(screen.getByRole("alert").textContent).toContain("You're on your way!");
    expect(within(card("034")).getByText("On the way")).toBeTruthy();

    fireEvent.click(within(card("034")).getByRole("button", { name: "Collected" }));
    expect(order("034")).toBeNull();
    expect(screen.getByText("Collected. Enjoy your meal!")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Get this at my counter" }).getAttribute("href")).toBe(
      "#book",
    );
    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(within(card("034")).getByRole("button", { name: "READY" })).toBeTruthy();
  });

  it.each([
    ["In another app", "#034"],
    ["On the order page", "Collect it at the counter"],
  ])("%s: READY reaches the phone there", (mode, text) => {
    vi.useFakeTimers();
    renderWithIntl(<DemoSimulator />);
    fireEvent.click(screen.getByRole("button", { name: mode }));
    tapReady();
    act(() => vi.advanceTimersByTime(UNDO_MS));
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Your order is ready!");
    expect(alert.textContent).toContain(text);
    fireEvent.click(within(alert).getByRole("button", { name: "I'm coming" }));
    expect(within(card("034")).getByText("On the way")).toBeTruthy();
  });

  it("the order card counts the real waiting time", () => {
    vi.useFakeTimers();
    renderWithIntl(<DemoSimulator />);
    act(() => vi.advanceTimersByTime(65_000));
    expect(screen.getByText("Waiting 1:05")).toBeTruthy();
  });

  it("Undo puts the order back before the customer hears anything", () => {
    vi.useFakeTimers();
    renderWithIntl(<DemoSimulator />);
    tapReady();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    act(() => vi.advanceTimersByTime(UNDO_MS * 2));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(within(card("034")).getByRole("button", { name: "READY" })).toBeTruthy();
  });

  it("the sound can be switched off", () => {
    renderWithIntl(<DemoSimulator />);
    fireEvent.click(screen.getByRole("button", { name: "Sound on" }));
    expect(screen.getByRole("button", { name: "Sound off" }).getAttribute("aria-pressed")).toBe(
      "false",
    );
  });
});

describe("hero phone", () => {
  afterEach(() => vi.useRealTimers());

  it("has no accessibility violations", async () => {
    const { container } = renderWithIntl(<HeroPhone />);
    expect((await axe(container)).violations).toEqual([]);
  });

  it("plays the customer's journey, and can be paused or stepped", () => {
    vi.useFakeTimers();
    renderWithIntl(<HeroPhone />);
    expect(screen.getByText("They scan the QR at your counter")).toBeTruthy();
    act(() => vi.advanceTimersByTime(SCENE_MS * 3));
    expect(screen.getByText("READY: their phone rings")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    act(() => vi.advanceTimersByTime(SCENE_MS * 3));
    expect(screen.getByText("READY: their phone rings")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Show step 5" }));
    expect(screen.getByText("Even inside another app")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show step 5" }).getAttribute("aria-current")).toBe(
      "step",
    );
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
  });
});
