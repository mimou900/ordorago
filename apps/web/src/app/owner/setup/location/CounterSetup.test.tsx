import { fireEvent, screen, waitFor } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bodyOf, mockApi, renderWithIntl } from "../../../../../test/render";
import { draw } from "@/owner/look";
import { CounterSetup } from "./CounterSetup";

const assign = vi.fn();
beforeEach(() => vi.stubGlobal("location", { assign }));
afterEach(() => {
  vi.unstubAllGlobals();
  assign.mockClear();
});
const render = () =>
  renderWithIntl(
    <CounterSetup
      orgId="org1"
      name="Café Lune"
      look={draw({ foodKind: "cafe", dish: null, tint: null })}
      languages={["lt", "en"]}
      timezone="Europe/Vilnius"
      pickup="Atsiimkite prie prekystalio"
    />,
  );
const next = () => fireEvent.click(screen.getByRole("button", { name: "Next" }));

describe("setting up the counter", () => {
  it("creates the location from two taps, with the country's own defaults", async () => {
    const fetchMock = mockApi({ status: 201, body: { id: "b1" } });
    const { container } = render();
    expect(screen.getByRole("img", { name: "Step 3 of 6" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /40 to 100 an hour/ }));
    expect((await axe(container)).violations).toEqual([]);
    next();
    expect(screen.getByRole("img", { name: "Step 4 of 6" })).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
    next();
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/owner"));
    const call = fetchMock.mock.calls[0] as unknown[];
    expect(String(call[0])).toContain("/v1/organizations/org1/branches");
    expect(bodyOf(call)).toEqual({
      name: "Café Lune",
      slug: expect.stringMatching(/^cafe-lune-/) as string,
      timezone: "Europe/Vilnius",
      defaultLocale: "lt",
      pickupText: "Atsiimkite prie prekystalio",
      settings: {
        numberFormat: { kind: "range", min: 1, max: 999 },
        languages: ["lt", "en"],
        orderQr: "staff",
        counter: "two",
      },
    });
  });

  it("takes the numbers from one receipt, and draws them on it", async () => {
    const fetchMock = mockApi({ status: 201, body: {} });
    const { container } = render();
    next();
    fireEvent.click(screen.getByRole("button", { name: "A letter and a number" }));
    const field = screen.getByLabelText("A number from your receipts");
    fireEvent.change(field, { target: { value: "" } });
    next();
    expect(screen.getByText(/like A34/)).toBeTruthy();
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "b-1204" } });
    expect(container.querySelector(".receipts [aria-pressed=true]")?.textContent).toBe("B-1204");
    next();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(bodyOf(fetchMock.mock.calls[0] as unknown[])).toMatchObject({
      settings: { numberFormat: { kind: "prefix", prefix: "B", digits: 4 }, orderQr: "staff" },
    });
  });

  it("gives the numbers itself when receipts have none, and says when it did not save", async () => {
    const fetchMock = mockApi({ status: 500, body: {} });
    render();
    next();
    fireEvent.click(screen.getByRole("button", { name: "No number" }));
    expect(screen.queryByLabelText("A number from your receipts")).toBeNull();
    next();
    expect((await screen.findByRole("alert")).textContent).toContain("didn't save");
    expect(bodyOf(fetchMock.mock.calls[0] as unknown[])).toMatchObject({
      settings: { orderQr: "auto" },
    });
    expect(assign).not.toHaveBeenCalled();
  });
});
