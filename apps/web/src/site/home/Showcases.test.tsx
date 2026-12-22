import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithIntl } from "../../../test/render";
import { PrivacyShowcase, StaffShowcase } from "./Showcases";

describe("staff features you can try", () => {
  it("READY, then undo inside the 3 seconds: nobody is alerted", () => {
    renderWithIntl(<StaffShowcase />);
    fireEvent.click(screen.getByRole("button", { name: /3 seconds to undo/ }));
    fireEvent.click(screen.getByRole("button", { name: "READY" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByText("Undone. Nobody was alerted.")).toBeTruthy();
  });

  it("offline taps wait on the tablet and go out when the Wi-Fi is back", () => {
    renderWithIntl(<StaffShowcase />);
    fireEvent.click(screen.getByRole("button", { name: /Works offline/ }));
    fireEvent.click(screen.getByRole("button", { name: "Collected" }));
    expect(screen.getByText(/Saved on the tablet/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Wi-Fi is back" }));
    expect(screen.getByText("Sent. Nothing lost.")).toBeTruthy();
  });

  it("the counter screen calls the next number", () => {
    renderWithIntl(<StaffShowcase />);
    fireEvent.click(screen.getByRole("button", { name: /Counter screen/ }));
    fireEvent.click(screen.getByRole("button", { name: "Call the next order" }));
    expect(screen.getAllByText("036").length).toBeGreaterThan(0);
  });
});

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
