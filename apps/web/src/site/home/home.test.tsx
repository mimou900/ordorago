import { act, fireEvent, render, screen } from "@testing-library/react";
import { existsSync } from "node:fs";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import lt from "../../../messages/lt.json";
import { renderWithIntl } from "../../../test/render";
import { HeroMoment, READY_AFTER_MS } from "./HeroMoment";
import { LanguageDemo } from "./LanguageDemo";
import { HomePage } from "../HomePage";

const sources = (root: ParentNode) =>
  [...root.querySelectorAll("img, source")].map(
    (el) => el.getAttribute("src") ?? el.getAttribute("srcset") ?? "",
  );

describe("the first screen", () => {
  afterEach(() => vi.useRealTimers());

  it("turns READY once, by itself", () => {
    vi.useFakeTimers();
    renderWithIntl(<HeroMoment alt="Your order is ready!" />);
    const image = () => screen.getByRole("img", { name: "Your order is ready!" });
    expect(image().getAttribute("src")).toBe("/site/screens/en/phone-preparing.webp");
    act(() => vi.advanceTimersByTime(READY_AFTER_MS));
    expect(image().getAttribute("src")).toBe("/site/screens/en/phone-ready.webp");
  });
});

describe("the product screens", () => {
  it("are in the visitor's language, and every file exists", () => {
    const { container } = render(
      <NextIntlClientProvider locale="lt" messages={lt} timeZone="Europe/Vilnius">
        <HomePage />
      </NextIntlClientProvider>,
    );
    const shots = sources(container);
    expect(shots.length).toBeGreaterThan(10);
    for (const src of shots) {
      expect(src).toMatch(/^\/site\/screens\/lt\//);
      expect(existsSync(`public${src}`), src).toBe(true);
    }
  });

  it("the language buttons change the phone, not the page", () => {
    renderWithIntl(<LanguageDemo title="Their phone, their language." />);
    expect(screen.getByRole("img", { name: "Your order is ready!" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Français" }));
    const image = screen.getByRole("img", { name: "Votre commande est prête !" });
    expect(image.getAttribute("src")).toBe("/site/screens/fr/phone-ready.webp");
    expect(screen.getByRole("heading", { name: "Their phone, their language." })).toBeTruthy();
  });
});
