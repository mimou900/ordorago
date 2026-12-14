import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { renderWithIntl } from "../../../test/render";
import { DemoSimulator, LOCKED_MS, UNDO_MS } from "./DemoSimulator";

vi.mock("@/staff/sound", () => ({
  confirmClick: vi.fn(),
  counterChime: vi.fn(),
  unlockSound: vi.fn(),
}));

const order = (n: string) => screen.queryByRole("listitem", { name: `Order ${n}` });
const card = (n: string) => screen.getByRole("listitem", { name: `Order ${n}` });

describe("home page demo", () => {
  // axe needs real timers: each test switches to fake ones after its checks
  afterEach(() => vi.useRealTimers());

  it("plays the whole order: READY held for undo, the alert, I'm coming, Collected", async () => {
    const { container } = renderWithIntl(<DemoSimulator />);
    expect((await axe(container)).violations).toEqual([]);
    vi.useFakeTimers();
    expect(screen.getByText("Tap READY on order 034.")).toBeTruthy();
    expect(screen.getByText("Being prepared")).toBeTruthy();

    fireEvent.click(within(card("034")).getByRole("button", { name: "READY" }));
    expect(screen.getByText("You have 3 seconds to undo.")).toBeTruthy();
    // Held: the customer is not alerted during the undo window (CLAUDE.md rule 12)
    act(() => vi.advanceTimersByTime(UNDO_MS - 1));
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText("Being prepared")).toBeTruthy();

    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole("status").textContent).toContain("Order 034 is ready");
    act(() => vi.advanceTimersByTime(LOCKED_MS));
    expect(screen.getByRole("alert").textContent).toContain("Your order is ready!");
    vi.useRealTimers();
    expect((await axe(container)).violations).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "I'm coming" }));
    expect(screen.getByText("You're on your way!")).toBeTruthy();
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

  it("Undo puts the order back before the customer hears anything", () => {
    vi.useFakeTimers();
    renderWithIntl(<DemoSimulator />);
    fireEvent.click(within(card("034")).getByRole("button", { name: "READY" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    act(() => vi.advanceTimersByTime(UNDO_MS + LOCKED_MS));
    expect(screen.queryByRole("status")).toBeNull();
    expect(within(card("034")).getByRole("button", { name: "READY" })).toBeTruthy();
  });

  it("the sound can be switched off", () => {
    renderWithIntl(<DemoSimulator />);
    const sound = screen.getByRole("button", { name: "Sound on" });
    expect(sound.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(sound);
    expect(screen.getByRole("button", { name: "Sound off" }).getAttribute("aria-pressed")).toBe(
      "false",
    );
  });
});
