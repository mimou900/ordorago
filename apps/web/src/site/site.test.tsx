import { fireEvent, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import en from "../../messages/en.json";
import fr from "../../messages/fr.json";
import lt from "../../messages/lt.json";
import { renderWithIntl } from "../../test/render";
import { HomePage } from "./HomePage";
import { LegalPage, type LegalPageName } from "./LegalPage";
import { findPlace, MARKETS, type Market } from "./markets";
import { OPERATOR } from "./operator";
import { PagerPage } from "./PagerPage";
import { PlacePage, PlacesPage } from "./PlacePages";
import { SupportPage } from "./SupportPage";

const pages = {
  home: () => <HomePage />,
  pager: () => <PagerPage />,
  restaurants: () => <PlacesPage />,
  lithuania: () => <PlacePage place={{ market: MARKETS[0] as Market }} />,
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
      expect(screen.getByText(/^© 20\d\d ORDORAGO\. All rights reserved\.$/)).toBeTruthy();
      // In the header, and in the footer for phones
      for (const link of screen.getAllByRole("link", { name: "Restaurant sign-in" })) {
        expect(link.getAttribute("href")).toBe("/owner?lang=en");
      }
      expect((await axe(container)).violations).toEqual([]);
    },
    // The home page draws many devices: axe needs longer than the default 5 s under load
    20_000,
  );

  it("the home page leads with one ask, the journey, the screens, the comparison and the offers", () => {
    renderWithIntl(<HomePage />);
    // "Start free" in the header and the hero, both to the account sign-up
    const starts = screen.getAllByRole("link", { name: "Start free" });
    expect(starts.length).toBeGreaterThanOrEqual(2);
    for (const link of starts) expect(link.getAttribute("href")).toBe("/sign-in?start&lang=en");
    // The founding offer leads to the plans
    expect(
      screen
        .getByRole("link", { name: "Founding offer: 30 days of Pro free" })
        .getAttribute("href"),
    ).toBe("#pricing");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    // Today against ORDORAGO: the drawings are for the eye, the words say the same
    const why = screen.getByRole("region", { name: "Sound familiar?" });
    expect(
      within(why)
        .getAllByRole("listitem")
        .map((item) => [...item.querySelectorAll("p")].map((p) => p.textContent).join("")),
    ).toEqual([
      "Today: Shouting numbersWith ORDORAGO: Their phone rings",
      "Today: Charging. Cleaning.With ORDORAGO: Just a QR code",
      "Today: Lost pagersWith ORDORAGO: Nothing to lose",
      "Today: Food goes coldWith ORDORAGO: “I'm coming”",
      "Today: Stuck at the counterWith ORDORAGO: Free to go",
    ]);
    // One order, told in three real screens; every step is there for a screen reader
    const journey = screen.getByRole("region", { name: "One order, from scan to pickup" });
    expect(
      within(journey)
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(["They scan.", "You tap READY.", "“I'm coming”"]);
    expect(within(journey).getByText("Real ORDORAGO screens, with sample orders.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Locked in a pocket" })).toBeTruthy();
    // The staff tablet's screens
    const staff = screen.getByRole("region", { name: "Built for a busy counter." });
    expect(
      within(staff)
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(["One tap: READY", "3 seconds to undo", '"I\'m coming"', "Counter screen"]);
    // Setting up, in three steps
    const setup = screen.getByRole("region", { name: "Set up in three steps." });
    expect(within(setup).getAllByRole("listitem")).toHaveLength(3);
    const compare = screen.getByRole("region", {
      name: "Stop shouting numbers. Stop buying buzzers.",
    });
    expect(within(compare).getAllByRole("term")).toHaveLength(8);
  });

  it("help tells a restaurant how to start, what it costs, and how to stop", () => {
    renderWithIntl(<SupportPage />);
    const answer = (q: string) => screen.getByRole("region", { name: q }).textContent;
    expect(answer("I run a restaurant. How do I start?")).toMatch(/Start free.*check.*QR code/);
    expect(answer("What does it cost my restaurant?")).toMatch(/30 days.*300 orders a month/);
    expect(answer("How do I cancel, or get my money back?")).toMatch(/dashboard.*30 days/);
  });

  it("shows how it works, then the problem it solves, and the buzzers near the end", () => {
    const { container } = renderWithIntl(<HomePage />);
    const ids = [...container.querySelectorAll("main > section")].map((s) => s.id);
    expect(ids.slice(0, 4)).toEqual(["", "how", "why", "staff"]);
    expect(ids.slice(-5)).toEqual(["compare", "privacy", "pricing", "faq", "book"]);
  });

  it("the offers: three plans, three lengths, and the whole amount each time", () => {
    const { container } = renderWithIntl(<HomePage />);
    const pricing = container.querySelector("#pricing") as HTMLElement;
    const plan = (name: string) => within(pricing).getByRole("listitem", { name });
    expect(
      within(pricing)
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(["Pro", "Personalised", "Multi-branch"]);
    expect(within(plan("Pro")).getByText("€19")).toBeTruthy();
    expect(within(plan("Pro")).getByText("€456 once, for 27 months.")).toBeTruthy();
    expect(within(plan("Pro")).getByText("Then €348 a year.")).toBeTruthy();
    expect(within(plan("Pro")).getByText("Save 51%")).toBeTruthy();
    // Not built yet, so it says so
    expect(within(plan("Personalised")).getByText("Soon")).toBeTruthy();
    expect(within(plan("Pro")).getByRole("link", { name: "Start free" }).getAttribute("href")).toBe(
      "/sign-in?start&lang=en",
    );

    const multi = plan("Multi-branch");
    const more = within(multi).getByRole("button", { name: "One branch more" });
    fireEvent.click(more);
    fireEvent.click(more);
    expect(within(multi).getByText("5 branches")).toBeTruthy();
    expect(within(multi).getByText("€75")).toBeTruthy();

    fireEvent.click(within(pricing).getByRole("button", { name: "Monthly" }));
    expect(within(plan("Pro")).getByText("€39")).toBeTruthy();
    expect(within(plan("Personalised")).getByText(/plus €290 once/)).toBeTruthy();
    expect(within(pricing).queryByText(/^Save/)).toBeNull();
    fireEvent.click(within(pricing).getByRole("button", { name: "Café" }));
    expect(within(pricing).getByText("Café Lune")).toBeTruthy();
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
    // One tap on the answer; "100 to 300" is chosen to start with
    const volume = screen.getByRole("group", { name: "Orders on a busy day" });
    expect(within(volume).getByRole("radio", { name: "100 to 300" })).toHaveProperty(
      "checked",
      true,
    );
    fireEvent.click(within(volume).getByRole("radio", { name: "More than 300" }));
    fireEvent.click(screen.getByRole("button", { name: "Book my demo" }));
    const url = new URL(location.href);
    expect(url.protocol).toBe("mailto:");
    expect(url.pathname).toBe(OPERATOR.email);
    expect(url.searchParams.get("subject")).toBe("Demo request: Kepykla");
    expect(url.searchParams.get("body")).toBe(
      "Restaurant: Kepykla\nCity: Vilnius\nContact: owner@example.com\nOrders on a busy day: More than 300",
    );
    expect(screen.getByRole("status").textContent).toContain("Your email app has opened");
    vi.unstubAllGlobals();
  });

  it("the help page leads with a working contact address (App Store guideline 1.5)", () => {
    renderWithIntl(<SupportPage />);
    // In the page itself, not only in the footer
    const main = screen.getByRole("main");
    expect(within(main).getByRole("link", { name: OPERATOR.email }).getAttribute("href")).toBe(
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
    expect(text).toMatch(/Last updated: December 29, 2026|Last updated: 26 December 2026/);
  });

  it("the legal notice shows the operator, and the address or how to get it", () => {
    renderWithIntl(<LegalPage page="legal" />);
    const text = document.body.textContent ?? "";
    expect(text).toContain(`${OPERATOR.name}, individual, Lithuania`);
    expect(text).toContain(OPERATOR.address ?? `available on request at ${OPERATOR.email}`);
    expect(text).toContain("Vercel Inc.");
  });

  it("the pager guide is fair to buzzers and gives the real prices", () => {
    renderWithIntl(<PagerPage />);
    const table = screen.getByRole("table", { name: "Side by side" });
    expect(within(table).getAllByRole("rowheader")).toHaveLength(4);
    expect(screen.getByRole("heading", { name: "Choose buzzers if" })).toBeTruthy();
    const main = screen.getByRole("main").textContent ?? "";
    expect(main).toContain("free for up to 300 orders a month");
    expect(main).toContain("Pro costs €39 a month, or €19 a month when you pay for two years");
  });

  it("a country's page says what is true there, and its footer keeps the country", () => {
    renderWithIntl(<PlacePage place={{ market: MARKETS[0] as Market }} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("ORDORAGO in Lithuania");
    expect(screen.getByText("Lietuvių, Français, English")).toBeTruthy();
    expect(screen.getByText(/VDAI/)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Cities" })).toBeNull();
    expect(
      screen.getAllByRole("link", { name: "Français" }).map((l) => l.getAttribute("href")),
    ).toEqual(["/fr/restaurants/lithuania"]);
  });

  it("a city gets its own page as soon as it has its own words", () => {
    const market = { code: "LT", slug: "lithuania", cities: ["vilnius"] };
    const messages = structuredClone(en) as typeof en & Record<string, unknown>;
    Object.assign(messages.site.restaurants.countries.LT, {
      cities: { vilnius: { title: "ORDORAGO in Vilnius", lede: "Here.", about: "Only here." } },
    });
    const show = (page: React.ReactElement) =>
      render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="Europe/Vilnius">
          {page}
        </NextIntlClientProvider>,
      );
    const country = show(<PlacePage place={{ market }} />);
    expect(screen.getByRole("link", { name: "ORDORAGO in Vilnius" }).getAttribute("href")).toBe(
      "/en/restaurants/lithuania/vilnius",
    );
    country.unmount();
    show(<PlacePage place={{ market, city: "vilnius" }} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("ORDORAGO in Vilnius");
    expect(screen.getByText("Only here.")).toBeTruthy();
    expect(findPlace(["lithuania", "vilnius"], [market])).toEqual({ market, city: "vilnius" });
    expect(findPlace(["lithuania", "kaunas"], [market])).toBeNull();
    expect(findPlace([], [market])).toBeNull();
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
