import { FOODS, foodOf, type Food } from "@ordorago/shared/foods";
import { fireEvent, screen, within } from "@testing-library/react";
import { axe } from "vitest-axe";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "../../test/render";
import { CookPicker } from "./CookPicker";

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const setUp = (props: Partial<Parameters<typeof CookPicker>[0]> = {}) => {
  const onChoose = vi.fn();
  return {
    onChoose,
    ...renderWithIntl(<CookPicker chosen={null} onChoose={onChoose} {...props} />),
  };
};

describe("what do you cook?", () => {
  it("one food: tap it, then Next", async () => {
    const { onChoose, container } = setUp();
    expect(screen.getAllByRole("button")).toHaveLength(12);
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    tap("Kebab");
    expect(onChoose).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Kebab" }).getAttribute("aria-pressed")).toBe("true");
    expect((await axe(container)).violations).toEqual([]);
    tap("Next");
    expect(onChoose).toHaveBeenCalledWith({ foodKind: "kebab", also: [], dish: null, tint: null });
  });

  it("burgers and pizza: the first gives the colour, and a tap changes which one", async () => {
    const { onChoose, container } = setUp();
    tap("Burgers");
    tap("Pizza");
    expect(screen.getByText(/Your colour comes from Burgers/)).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
    tap("Pizza: use its colour");
    expect(screen.getByText(/Your colour comes from Pizza/)).toBeTruthy();
    tap("Next");
    expect(onChoose).toHaveBeenCalledWith({
      foodKind: "pizza",
      also: ["burger"],
      dish: null,
      tint: null,
    });
  });

  it("a second tap takes a food off; six at most", () => {
    setUp();
    tap("Burgers");
    tap("Burgers");
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    for (const name of ["Burgers", "Kebab", "Pizza", "Chicken", "Sushi", "Noodles", "Tacos"])
      tap(name);
    expect(screen.getByRole("status").textContent).toContain("Up to 6");
    expect(screen.getByRole("button", { name: "Tacos" }).getAttribute("aria-pressed")).toBe(
      "false",
    );
  });

  it("opens with what they chose before", () => {
    setUp({ chosen: { foodKind: "cafe", also: ["bakery"], dish: null, tint: null } });
    const chosen = within(screen.getByRole("list", { name: "What you sell" }));
    expect(chosen.getAllByRole("button")).toHaveLength(2);
  });

  it("something else asks for the dish and a colour, shown in the shop at once", async () => {
    const { onChoose, container } = setUp();
    tap("Something else");
    tap("Next");
    expect(onChoose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
    fireEvent.change(screen.getByLabelText("What do you make?"), {
      target: { value: " Falafel " },
    });
    fireEvent.click(screen.getByRole("radio", { name: "Blue" }));
    expect(container.querySelector("svg.shop")?.textContent).toContain("Falafel");
    expect((await axe(container)).violations).toEqual([]);
    tap("Next");
    expect(onChoose).toHaveBeenCalledWith({
      foodKind: "other",
      also: [],
      dish: "Falafel",
      tint: "noodles",
    });
  });

  it("the dish can stay empty, and the way back shows every dish again", () => {
    const { onChoose } = setUp();
    tap("Something else");
    tap("Next");
    tap("Next");
    expect(onChoose).toHaveBeenCalledWith({
      foodKind: "other",
      also: [],
      dish: null,
      tint: "other",
    });
    tap("See all the dishes");
    expect(screen.getByRole("button", { name: "Pizza" })).toBeTruthy();
  });

  it("beside another food, something else asks only for its name", () => {
    const { onChoose } = setUp();
    tap("Pizza");
    tap("Something else");
    tap("Next");
    expect(screen.queryByRole("radio")).toBeNull();
    fireEvent.change(screen.getByLabelText("What do you make?"), { target: { value: "Falafel" } });
    tap("Next");
    expect(onChoose).toHaveBeenCalledWith({
      foodKind: "pizza",
      also: ["other"],
      dish: "Falafel",
      tint: null,
    });
  });
});

describe("with more than thirty foods", () => {
  const many: Food[] = [
    ...FOODS.filter((f) => f.id !== "other"),
    ...Array.from({ length: 22 }, (_, i) => ({
      ...foodOf("ice"),
      id: `more${String.fromCharCode(97 + i)}`,
      names: { en: i === 21 ? "Crêpes" : `Food ${i}`, fr: "x", lt: "x" },
    })),
    foodOf("other"),
  ];
  const cards = (container: HTMLElement) => container.querySelectorAll(".shop-kind").length;

  it("shows the common ones first, then all of them", () => {
    const { container } = setUp({ foods: many });
    expect(cards(container)).toBe(12);
    tap("See all 34");
    expect(cards(container)).toBe(34);
  });

  it("finds one without its accent, and always offers something else", () => {
    const { container } = setUp({ foods: many });
    const search = screen.getByRole("searchbox", { name: "Search" });
    fireEvent.change(search, { target: { value: "crepe" } });
    expect(screen.getByRole("button", { name: "Crêpes" })).toBeTruthy();
    expect(cards(container)).toBe(2);
    fireEvent.change(search, { target: { value: "zzz" } });
    expect(screen.getByText(/Not in our list/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Something else" })).toBeTruthy();
  });
});
