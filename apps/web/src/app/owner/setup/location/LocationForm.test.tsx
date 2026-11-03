import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bodyOf, mockApi, push, renderWithIntl } from "../../../../../test/render";
import { LocationForm } from "./LocationForm";

afterEach(() => {
  vi.unstubAllGlobals();
  push.mockClear();
});

const ORG = "11111111-1111-4111-8111-111111111111";
const form = () =>
  renderWithIntl(
    <LocationForm
      orgId={ORG}
      liveLocales={["lt", "fr", "en"]}
      defaultLanguages={["lt", "en"]}
      defaultTimezone="Europe/Vilnius"
      defaultPickup="Collect it at the counter"
    />,
  );
const preview = () => screen.getByText("A customer types").parentElement as HTMLElement;

describe("first location", () => {
  it("has no accessibility violations", async () => {
    const { container } = form();
    expect((await axe(container)).violations).toEqual([]);
  });

  it("shows the tracker: signed in and business done, location next", () => {
    form();
    expect(
      screen.getByRole("img", { name: "Setup: business done. Next, your first location." }),
    ).toBeTruthy();
  });

  it("previews what a customer types, from the real parser", () => {
    form();
    expect(within(preview()).getByText("034")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "50" } });
    expect(within(preview()).getByText("34")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /Letter, then numbers/ }));
    expect(within(preview()).getByText("A034")).toBeTruthy();
  });

  it("flags impossible number ranges instead of submitting them", () => {
    const fetchMock = mockApi();
    form();
    fireEvent.change(screen.getByLabelText("Location name"), { target: { value: "Old Town" } });
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "500" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "10" } });
    expect(within(preview()).getByText("Check the numbers above.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Create location" }));
    expect(screen.getByText(/“From” must be lower than “To”/)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lists chosen languages: the main one has no Remove, others can be removed and added back", () => {
    form();
    const list = screen.getByRole("list", { name: "Chosen languages" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(within(list).queryByRole("button", { name: "Remove Lietuvių" })).toBeNull();

    fireEvent.click(within(list).getByRole("button", { name: "Remove English" }));
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);

    const add = screen.getByLabelText("Add a language");
    expect(Array.from(add.querySelectorAll("option"), (o) => o.textContent)).toEqual([
      "Choose a language",
      "Français",
      "English",
    ]);
    fireEvent.change(add, { target: { value: "fr" } });
    expect(within(list).getByText("Français")).toBeTruthy();
  });

  it("requires a name and focuses it", () => {
    form();
    fireEvent.click(screen.getByRole("button", { name: "Create location" }));
    expect(screen.getByText("Enter a name for this location.")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText("Location name"));
  });

  it("creates the location with a hidden slug and goes to the ready screen", async () => {
    const fetchMock = mockApi({
      status: 201,
      body: { id: "22222222-2222-4222-8222-222222222222" },
    });
    form();
    fireEvent.change(screen.getByLabelText("Location name"), {
      target: { value: "Vilnius Old Town" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create location" }));
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith(
        "/owner/setup/done?branch=22222222-2222-4222-8222-222222222222",
      ),
    );

    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(url).toBe(`http://localhost:4000/v1/organizations/${ORG}/branches`);
    const body = bodyOf(fetchMock.mock.calls[0] as unknown[]);
    expect(body).toMatchObject({
      name: "Vilnius Old Town",
      timezone: "Europe/Vilnius",
      defaultLocale: "lt",
      pickupText: "Collect it at the counter",
      settings: { numberFormat: { kind: "range", min: 1, max: 999 }, languages: ["lt", "en"] },
    });
    expect(body.slug).toMatch(/^vilnius-old-town-[a-z0-9]+$/);
  });

  it("retries once with a fresh slug if the random one is taken", async () => {
    const fetchMock = mockApi(
      { status: 409, body: { code: "slug_taken", message: "x" } },
      { status: 201, body: { id: "33333333-3333-4333-8333-333333333333" } },
    );
    form();
    fireEvent.change(screen.getByLabelText("Location name"), { target: { value: "Old Town" } });
    fireEvent.click(screen.getByRole("button", { name: "Create location" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("explains a failed save", async () => {
    mockApi({ status: 500, body: { code: "internal_error", message: "x" } });
    form();
    fireEvent.change(screen.getByLabelText("Location name"), { target: { value: "Old Town" } });
    fireEvent.click(screen.getByRole("button", { name: "Create location" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/wasn't created/);
  });
});
