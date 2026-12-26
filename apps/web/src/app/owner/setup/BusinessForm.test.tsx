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
  look: { foodKind: "pizza", also: [], dish: null, tint: null } as const,
  onBack: vi.fn(),
};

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

  it("has no accessibility violations and shows step two of six", async () => {
    const { container } = renderWithIntl(<BusinessForm {...props} />);
    expect(screen.getByRole("img", { name: "Step 2 of 6" })).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
  });

  const thatsUs = () => fireEvent.click(screen.getByRole("button", { name: "That’s us" }));
  const fill = (values: Partial<Record<string, string>> = {}) => {
    const all = {
      "Restaurant name": " Kepykla UAB ",
      Address: "Pilies g. 12, Vilnius",
      "Website or Google Maps link": "maps.app.goo.gl/kepykla",
      "Business phone": "+370 612 34567",
      ...values,
    };
    for (const [label, value] of Object.entries(all)) {
      // The sign first, then what we need to check them
      if (label === "Website or Google Maps link") thatsUs();
      const field = screen.queryByLabelText(label);
      if (field) fireEvent.change(field, { target: { value } });
    }
  };

  it("sends the details for review and moves on to the location", async () => {
    const fetchMock = mockApi({ status: 201, body: { id: "x" } });
    renderWithIntl(<BusinessForm {...props} />);
    fill();
    fireEvent.change(screen.getByLabelText(/VAT or company number/), {
      target: { value: " FR40303265045 " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send for review" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/owner/setup/location"));
    expect(bodyOf(fetchMock.mock.calls[0] as unknown[])).toEqual({
      look: props.look,
      name: "Kepykla UAB",
      country: "LT",
      address: "Pilies g. 12, Vilnius",
      websiteUrl: "https://maps.app.goo.gl/kepykla",
      phone: "+37061234567",
      companyNumber: "FR40303265045",
    });
  });

  it("leaves the company number out when it is empty", async () => {
    const fetchMock = mockApi({ status: 201, body: { id: "x" } });
    renderWithIntl(<BusinessForm {...props} />);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Send for review" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(bodyOf(fetchMock.mock.calls[0] as unknown[])).not.toHaveProperty("companyNumber");
  });

  it("requires a name and moves focus to it", () => {
    const fetchMock = mockApi();
    renderWithIntl(<BusinessForm {...props} />);
    fill({ "Restaurant name": "" });
    expect(screen.getByText("Enter your business name.")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText("Restaurant name"));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("names every field that is wrong and links each error to its field", async () => {
    const fetchMock = mockApi();
    const { container } = renderWithIntl(<BusinessForm {...props} />);
    fill({ Address: "" });
    const address = screen.getByLabelText("Address");
    expect(address.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(address);
    expect(screen.getByText("Enter your restaurant's address.")).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
    fill({
      "Website or Google Maps link": "http://kepykla.lt",
      "Business phone": "call me",
    });
    fireEvent.click(screen.getByRole("button", { name: "Send for review" }));
    expect(fetchMock).not.toHaveBeenCalled();
    const link = screen.getByLabelText("Website or Google Maps link");
    expect(link.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(link);
    expect(
      screen.getByText("Enter a link that starts with https://, like your Google Maps page."),
    ).toBeTruthy();
    fireEvent.change(link, { target: { value: "kepykla.lt" } });
    fireEvent.click(screen.getByRole("button", { name: "Send for review" }));
    const phone = screen.getByLabelText("Business phone");
    expect(phone.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(phone);
    expect(screen.getByText("A phone number has only digits. Take the letters out.")).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
  });

  it("asks for the name and address alone first, and goes back to them with what was typed", () => {
    renderWithIntl(<BusinessForm {...props} />);
    expect(screen.getAllByRole("textbox")).toHaveLength(2);
    fill();
    expect(screen.getByRole("heading", { name: "Help us check it’s you" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Put your name up" }));
    expect((screen.getByLabelText("Address") as HTMLInputElement).value).toBe(
      "Pilies g. 12, Vilnius",
    );
  });

  it("says when it could not save", async () => {
    mockApi({ status: 500, body: {} });
    renderWithIntl(<BusinessForm {...props} />);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Send for review" }));
    expect(
      await screen.findByText("Your business wasn't saved. Check your connection and try again."),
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
    change("Address", "Torstr. 1, Berlin");
    fireEvent.click(screen.getByRole("button", { name: "That’s us" }));
    expect(screen.getByRole("button", { name: "Country code: Germany, +49" })).toBeTruthy();
    change("Website or Google Maps link", "imbiss.de");
    change("Business phone", "0151 / 234 567 89");
    fireEvent.click(screen.getByRole("button", { name: "Send for review" }));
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
