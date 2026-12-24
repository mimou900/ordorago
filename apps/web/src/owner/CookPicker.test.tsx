import { fireEvent, screen } from "@testing-library/react";
import { axe } from "vitest-axe";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "../../test/render";
import { CookPicker } from "./CookPicker";

describe("what do you cook?", () => {
  it("one tap on a dish chooses it", async () => {
    const onChoose = vi.fn();
    const { container } = renderWithIntl(<CookPicker chosen={null} onChoose={onChoose} />);
    expect(screen.getAllByRole("button")).toHaveLength(12);
    expect((await axe(container)).violations).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Kebab" }));
    expect(onChoose).toHaveBeenCalledWith({ foodKind: "kebab", dish: null, tint: null });
  });

  it("something else asks for the dish and a colour, shown in the shop at once", async () => {
    const onChoose = vi.fn();
    const { container } = renderWithIntl(<CookPicker chosen={null} onChoose={onChoose} />);
    fireEvent.click(screen.getByRole("button", { name: "Something else" }));
    expect(onChoose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
    fireEvent.change(screen.getByLabelText("What do you make?"), {
      target: { value: " Falafel " },
    });
    fireEvent.click(screen.getByRole("radio", { name: "Blue" }));
    expect(container.querySelector("svg.shop")?.textContent).toContain("Falafel");
    expect((await axe(container)).violations).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(onChoose).toHaveBeenCalledWith({ foodKind: "other", dish: "Falafel", tint: "noodles" });
  });

  it("the dish can stay empty, and the way back shows every dish again", () => {
    const onChoose = vi.fn();
    renderWithIntl(<CookPicker chosen={null} onChoose={onChoose} />);
    fireEvent.click(screen.getByRole("button", { name: "Something else" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(onChoose).toHaveBeenCalledWith({ foodKind: "other", dish: null, tint: "other" });
    fireEvent.click(screen.getByRole("button", { name: "See all the dishes" }));
    expect(screen.getByRole("button", { name: "Pizza" })).toBeTruthy();
  });
});
