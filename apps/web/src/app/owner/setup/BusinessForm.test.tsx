import { fireEvent, screen, waitFor } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bodyOf, mockApi, push, renderWithIntl } from "../../../../test/render";
import { BusinessForm, withHttps } from "./BusinessForm";

afterEach(() => {
  vi.unstubAllGlobals();
  push.mockClear();
});

const props = {
  defaultCountry: "LT" as const,
  pickups: { lt: "Atsiimkite prie prekystalio", en: "Collect it at the counter" },
};

const next = () => fireEvent.click(screen.getByRole("button", { name: "Continue" }));
const create = () => fireEvent.click(screen.getByRole("button", { name: "Create my account" }));

describe("your business", () => {
  it("puts the name on the shop's sign as it is typed", () => {
    const { container } = renderWithIntl(<BusinessForm {...props} />);
    const sign = () => container.querySelector("svg.shop text")?.textContent;
    expect(sign()).toBe("Your name here");
    fireEvent.change(screen.getByLabelText("Restaurant name"), {
      target: { value: "Bella Napoli" },
    });
    expect(sign()).toBe("Bella Napoli");
  });

  it("says it is free before asking anything, with no accessibility violations", async () => {
    const { container } = renderWithIntl(<BusinessForm {...props} />);
    expect(screen.getByText("30 days free. No card.")).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
  });

  const fill = (values: Partial<Record<string, string>> = {}) => {
    const all = {
      "Restaurant name": " Kepykla UAB ",
      Address: "Pilies g. 12, Vilnius",
      "Website, Google Maps or Instagram link": "maps.app.goo.gl/kepykla",
      Phone: "+370 612 34567",
      ...values,
    };
    for (const [label, value] of Object.entries(all)) {
      // The sign first, then what we need to check them
      if (label === "Address" && screen.queryByRole("button", { name: "Continue" })) next();
      const field = screen.queryByLabelText(label);
      if (field) fireEvent.change(field, { target: { value } });
    }
  };

  it("sends the details for us to check, with a first location nobody was asked about", async () => {
    const fetchMock = mockApi({ status: 201, body: { id: "x" } });
    renderWithIntl(<BusinessForm {...props} />);
    fill();
    create();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/owner"));
    expect(bodyOf(fetchMock.mock.calls[0] as unknown[])).toEqual({
      name: "Kepykla UAB",
      country: "LT",
      address: "Pilies g. 12, Vilnius",
      websiteUrl: "https://maps.app.goo.gl/kepykla",
      phone: "+37061234567",
      branch: {
        name: "Kepykla UAB",
        slug: expect.stringMatching(/^kepykla-uab-/) as string,
        timezone: "Europe/Vilnius",
        defaultLocale: "lt",
        pickupText: "Atsiimkite prie prekystalio",
        settings: {
          numberFormat: { kind: "range", min: 1, max: 999 },
          languages: ["lt", "en"],
          orderQr: "auto",
          counter: "first",
          guard: "added",
        },
      },
    });
  });

  it("tries once more when the hidden address was taken", async () => {
    const taken = { status: 409, body: { code: "slug_taken", message: "" } };
    const fetchMock = mockApi(taken, { status: 201, body: { id: "x" } });
    renderWithIntl(<BusinessForm {...props} />);
    fill();
    create();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/owner"));
    const slugs = fetchMock.mock.calls.map((c) => bodyOf(c as unknown[]).branch.slug);
    expect(new Set(slugs).size).toBe(2);
  });

  it("requires a name and moves focus to it", () => {
    const fetchMock = mockApi();
    renderWithIntl(<BusinessForm {...props} />);
    fill({ "Restaurant name": "" });
    expect(screen.getByText("Enter your restaurant's name.")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText("Restaurant name"));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("names every field that is wrong and links each error to its field", async () => {
    const fetchMock = mockApi();
    const { container } = renderWithIntl(<BusinessForm {...props} />);
    fill({ Address: "", "Website, Google Maps or Instagram link": "", Phone: "" });
    create();
    const address = screen.getByLabelText("Address");
    expect(address.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(address);
    expect(screen.getByText("Enter your restaurant's address.")).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
    fill({
      "Website, Google Maps or Instagram link": "http://kepykla.lt",
      Phone: "call me",
    });
    create();
    expect(fetchMock).not.toHaveBeenCalled();
    const link = screen.getByLabelText("Website, Google Maps or Instagram link");
    expect(link.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(link);
    expect(
      screen.getByText(
        "Enter a link to a page about your restaurant, like instagram.com/yourname.",
      ),
    ).toBeTruthy();
    fireEvent.change(link, { target: { value: "kepykla.lt" } });
    create();
    const phone = screen.getByLabelText("Phone");
    expect(phone.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(phone);
    expect(screen.getByText("A phone number has only digits. Take the letters out.")).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
  });

  it("asks for the name alone first, and goes back to it with what was typed", () => {
    renderWithIntl(<BusinessForm {...props} />);
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    fill();
    expect(screen.getByRole("heading", { name: "Where can we find you?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Restaurant name" }));
    expect((screen.getByLabelText("Restaurant name") as HTMLInputElement).value).toBe(
      " Kepykla UAB ",
    );
  });

  it("says when it could not save", async () => {
    mockApi({ status: 500, body: {} });
    renderWithIntl(<BusinessForm {...props} />);
    fill();
    create();
    expect(
      await screen.findByText("Your account wasn't created. Check your connection and try again."),
    ).toBeTruthy();
  });
});

describe("where they are", () => {
  const pick = (button: RegExp, search: string, country: RegExp) => {
    fireEvent.click(screen.getByRole("button", { name: button }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: search } });
    fireEvent.click(screen.getByRole("button", { name: country }));
  };

  it("another country changes the phone code with it, and both are sent", async () => {
    const fetchMock = mockApi({ status: 201, body: { id: "x" } });
    renderWithIntl(<BusinessForm {...props} />);
    // In its own language, on a page in English
    pick(/^Country/, "deutsch", /Germany/);
    expect(screen.getByRole("button", { name: /^Country/ }).textContent).toContain("Germany");
    const change = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    change("Restaurant name", "Imbiss");
    next();
    change("Address", "Torstr. 1, Berlin");
    expect(screen.getByRole("button", { name: "Country code: Germany, +49" })).toBeTruthy();
    change("Website, Google Maps or Instagram link", "imbiss.de");
    change("Phone", "0151 / 234 567 89");
    create();
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(bodyOf(fetchMock.mock.calls[0] as unknown[])).toMatchObject({
      country: "DE",
      phone: "+4915123456789",
    });
  });

  it("the list has no accessibility violations", async () => {
    const { container } = renderWithIntl(<BusinessForm {...props} />);
    fireEvent.click(screen.getByRole("button", { name: /^Country/ }));
    expect((await axe(container)).violations).toEqual([]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } });
    expect(screen.getByText("No country with that name.")).toBeTruthy();
  });
});

describe("withHttps", () => {
  it.each([
    ["kepykla.lt", "https://kepykla.lt"],
    ["  https://kepykla.lt ", "https://kepykla.lt"],
    ["http://kepykla.lt", "http://kepykla.lt"],
    ["", ""],
  ])("%s → %s", (input, output) => {
    expect(withHttps(input)).toBe(output);
  });
});
