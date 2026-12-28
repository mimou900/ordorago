import { fireEvent, screen, waitFor } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bodyOf, mockApi, push, renderWithIntl } from "../../../../test/render";
import { FixForm } from "./FixForm";

afterEach(() => {
  vi.unstubAllGlobals();
  push.mockClear();
});
const props = {
  orgId: "o1",
  country: "LT" as const,
  addressSearch: null,
  sent: {
    name: "Bela Burger",
    address: "Pilies g. 12, Vilnius",
    websiteUrl: "https://bella.example",
    phone: "+37061234567",
  },
};
const value = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value;

describe("correcting what they sent", () => {
  it("by themselves: everything as they sent it, and one mistake put right", async () => {
    const fetchMock = mockApi({ status: 200, body: {} });
    const { container } = renderWithIntl(<FixForm {...props} fields={[]} />);
    expect(screen.getByRole("heading", { name: "What you sent us" })).toBeTruthy();
    expect(value("Address")).toBe(props.sent.address);
    expect((await axe(container)).violations).toEqual([]);
    fireEvent.change(screen.getByLabelText("Restaurant name"), {
      target: { value: "Bella Burger" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/owner"));
    const call = fetchMock.mock.calls[0] as unknown[];
    expect(String(call[0])).toContain("/v1/organizations/o1/fix");
    expect(bodyOf(call)).toEqual({ ...props.sent, name: "Bella Burger" });
  });

  it("refuses an empty name, and says so", () => {
    const fetchMock = mockApi();
    renderWithIntl(<FixForm {...props} fields={[]} />);
    fireEvent.change(screen.getByLabelText("Restaurant name"), { target: { value: " " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Enter your restaurant's name.")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("when we asked: only that, empty, so they look at it again", async () => {
    const fetchMock = mockApi({ status: 200, body: {} });
    renderWithIntl(<FixForm {...props} fields={["address"]} />);
    expect(screen.getByRole("heading", { name: "One more thing" })).toBeTruthy();
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(value("Address")).toBe("");
    fireEvent.change(screen.getByLabelText("Address"), {
      target: { value: "Pilies g. 14, Vilnius" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send again" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(bodyOf(fetchMock.mock.calls[0] as unknown[])).toEqual({
      address: "Pilies g. 14, Vilnius",
    });
  });
});
