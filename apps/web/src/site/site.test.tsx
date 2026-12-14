import { fireEvent, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import fr from "../../messages/fr.json";
import lt from "../../messages/lt.json";
import { renderWithIntl } from "../../test/render";
import { HomePage } from "./HomePage";
import { LegalPage, type LegalPageName } from "./LegalPage";
import { OPERATOR } from "./operator";
import { SupportPage } from "./SupportPage";

const pages = {
  home: () => <HomePage />,
  support: () => <SupportPage />,
  privacy: () => <LegalPage page="privacy" />,
  terms: () => <LegalPage page="terms" />,
  legal: () => <LegalPage page="legal" />,
};

describe("public website", () => {
  it.each(Object.keys(pages) as (keyof typeof pages)[])(
    "%s: one heading, the shared header and footer, no accessibility violations",
    async (name) => {
      const { container } = renderWithIntl(pages[name]());
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
      const footer = screen.getByRole("navigation", { name: "About ORDORAGO" });
      for (const link of ["Help", "Privacy", "Terms", "Legal notice"]) {
        expect(within(footer).getByRole("link", { name: link })).toBeTruthy();
      }
      expect(screen.getByRole("link", { name: "Restaurant sign-in" }).getAttribute("href")).toBe(
        "/owner",
      );
      expect((await axe(container)).violations).toEqual([]);
    },
    // The home page draws many devices: axe needs longer than the default 5 s under load
    20_000,
  );

  it("the home page leads with one ask, the journey, three steps, the screens and the comparison", () => {
    renderWithIntl(<HomePage />);
    // "Book a demo" in the header and the hero, both to the form
    for (const link of screen.getAllByRole("link", { name: "Book a demo" })) {
      expect(link.getAttribute("href")).toBe("#book");
    }
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    // The hero phone's steps, and the demo below it
    expect(screen.getByRole("region", { name: "What the customer sees" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Locked in a pocket" })).toBeTruthy();
    // Every surface the product uses
    const screens = screen.getByRole("region", { name: "Wherever the phone is, it rings." });
    expect(
      within(screens)
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(["Lock screen", "Dynamic Island", "Counter screen"]);
    // How it works, in three steps
    const how = screen.getByRole("region", { name: "Three steps. No app, no buzzer." });
    expect(within(how).getAllByRole("listitem")).toHaveLength(3);
    const compare = screen.getByRole("region", { name: "Buzzer pagers vs. their own phone" });
    expect(within(compare).getAllByRole("term")).toHaveLength(4);
    // No prices on the site yet
    expect(document.body.textContent).not.toMatch(/€|\$|EUR/);
  });

  it("the demo request writes the email for the visitor", () => {
    const location = { href: "" };
    vi.stubGlobal("location", location);
    renderWithIntl(<HomePage />);
    const fill = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    fill("Restaurant name", "Kepykla");
    fill("City", "Vilnius");
    fill("Email or phone", "owner@example.com");
    fill("Orders on a busy day", "100 to 300");
    fireEvent.click(screen.getByRole("button", { name: "Book my demo" }));
    const url = new URL(location.href);
    expect(url.protocol).toBe("mailto:");
    expect(url.pathname).toBe(OPERATOR.email);
    expect(url.searchParams.get("subject")).toBe("Demo request: Kepykla");
    expect(url.searchParams.get("body")).toBe(
      "Restaurant: Kepykla\nCity: Vilnius\nContact: owner@example.com\nOrders on a busy day: 100 to 300",
    );
    expect(screen.getByRole("status").textContent).toContain("Your email app has opened");
    vi.unstubAllGlobals();
  });

  it("the help page leads with a working contact address (App Store guideline 1.5)", () => {
    renderWithIntl(<SupportPage />);
    expect(screen.getByRole("link", { name: OPERATOR.email }).getAttribute("href")).toBe(
      `mailto:${OPERATOR.email}`,
    );
    expect(screen.getAllByRole("heading", { level: 3 }).length).toBeGreaterThanOrEqual(5);
  });

  it("the privacy policy names the controller, the 24-hour deletion and the authorities", () => {
    renderWithIntl(<LegalPage page="privacy" />);
    const text = document.body.textContent ?? "";
    expect(text).toContain(OPERATOR.name);
    expect(text).toContain("deleted 24 hours after the order closes");
    expect(text).toContain("vdai.lrv.lt");
    expect(text).toContain("cnil.fr");
    expect(text).toMatch(/Last updated: December 14, 2026|Last updated: 14 December 2026/);
  });

  it("the legal notice shows the operator, and the address or how to get it", () => {
    renderWithIntl(<LegalPage page="legal" />);
    const text = document.body.textContent ?? "";
    expect(text).toContain(`${OPERATOR.name}, individual, Lithuania`);
    expect(text).toContain(OPERATOR.address ?? `available on request at ${OPERATOR.email}`);
    expect(text).toContain("Vercel Inc.");
  });

  it.each([
    ["fr", fr],
    ["lt", lt],
  ] as const)("every page renders in %s", (locale, messages) => {
    for (const [name, page] of Object.entries(pages)) {
      const { unmount } = render(
        <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Vilnius">
          {page()}
        </NextIntlClientProvider>,
      );
      expect(screen.getAllByRole("heading", { level: 1 }), name).toHaveLength(1);
      unmount();
    }
  });

  it.each(["privacy", "terms", "legal"] as LegalPageName[])(
    "%s has the same sections in every language",
    (page) => {
      const keys = (m: typeof fr) => Object.keys(m.site[page].sections);
      expect(keys(fr)).toEqual(keys(lt));
    },
  );
});
