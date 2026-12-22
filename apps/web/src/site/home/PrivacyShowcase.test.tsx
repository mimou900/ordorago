import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithIntl } from "../../../test/render";
import { PrivacyShowcase } from "./PrivacyShowcase";

describe("what one order leaves behind", () => {
  it("never asks for a name, email or phone; the alert address is gone 24 hours later", () => {
    renderWithIntl(<PrivacyShowcase />);
    expect(screen.getAllByText("Never asked")).toHaveLength(3);
    const alert = screen.getByText("Alert address").parentElement;
    if (!alert) throw new Error("no alert row");
    expect(within(alert).getByText(/Encrypted/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Jump 24 hours ahead" }));
    expect(within(alert).getByText("Deleted")).toBeTruthy();
  });
});
