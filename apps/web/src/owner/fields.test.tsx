import { act, fireEvent, screen } from "@testing-library/react";
import { useState } from "react";
import { axe } from "vitest-axe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "../../test/render";
import type { PhoneProblem } from "@/lib/phone";
import { AddressField, type AddressSearch } from "./AddressField";
import { PhoneField, type TypedPhone } from "./PhoneField";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("PhoneField", () => {
  function Phone() {
    const [value, setValue] = useState<TypedPhone>({ text: "", country: "LT" });
    const [problem, setProblem] = useState<PhoneProblem | null>(null);
    return (
      <PhoneField
        label="Phone"
        value={value}
        onChange={setValue}
        problem={problem}
        onProblem={setProblem}
      />
    );
  }
  const box = () => screen.getByLabelText<HTMLInputElement>("Phone");
  const type = (value: string) => fireEvent.change(box(), { target: { value } });

  it("says nothing while they type, then what is wrong, until it is right", async () => {
    const { container } = renderWithIntl(<Phone />);
    type("612 345");
    expect(box().getAttribute("aria-invalid")).toBeNull();
    fireEvent.blur(box());
    expect(screen.getByText("This number is too short for +370. Is a digit missing?")).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
    type("612 34567");
    expect(box().getAttribute("aria-invalid")).toBeNull();
  });

  it("a pasted number brings its own country, and the code is said once", () => {
    renderWithIntl(<Phone />);
    type("+33 6 12 34 56 78");
    expect(screen.getByRole("button", { name: "Country code: France, +33" })).toBeTruthy();
    fireEvent.blur(box());
    expect(box().value).toBe("6 12 34 56 78");
  });

  it("any code of the world can be chosen, by its number too", () => {
    renderWithIntl(<Phone />);
    fireEvent.click(screen.getByRole("button", { name: /^Country code/ }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "+216" } });
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Enter" });
    expect(screen.getByRole("button", { name: "Country code: Tunisia, +216" })).toBeTruthy();
  });
});

describe("AddressField", () => {
  const search: AddressSearch = {
    url: "https://maps.test/api/",
    near: { lat: 54.7, lon: 25.3, country: "LT" },
  };
  function Address({ on = search }: { on?: AddressSearch | null }) {
    const [value, setValue] = useState("");
    return (
      <AddressField label="Address" value={value} onChange={setValue} country="LT" search={on} />
    );
  }
  const answer = (...properties: object[]) => ({
    features: properties.map((p) => ({ properties: p })),
  });
  const street = { type: "street", name: "Pilies g.", city: "Vilnius", countrycode: "LT" };
  const house = {
    type: "house",
    street: "Pilies g.",
    housenumber: "8",
    city: "Vilnius",
    countrycode: "LT",
  };
  const service = (...answers: (object | Error)[]) => {
    const mock = vi.fn(async (_url: string) => {
      const next = answers.shift() ?? answer();
      if (next instanceof Error) throw next;
      return new Response(JSON.stringify(next), { status: 200 });
    });
    vi.stubGlobal("fetch", mock);
    vi.useFakeTimers();
    return mock;
  };
  const wait = () => act(() => vi.advanceTimersByTimeAsync(400));
  const box = () => screen.getByLabelText<HTMLInputElement>("Address");
  const type = (value: string) => fireEvent.change(box(), { target: { value } });

  it("asks once they pause, and fills the box with what they pick", async () => {
    const mock = service(answer({ ...house, postcode: "01403" }));
    renderWithIntl(<Address />);
    type("pi");
    await wait();
    expect(mock).not.toHaveBeenCalled();
    type("pilies");
    type("pilies 8");
    await wait();
    expect(mock).toHaveBeenCalledTimes(1);
    const option = screen.getByRole("option");
    expect(option.textContent).toBe("Pilies g. 801403 Vilnius");
    fireEvent.click(option);
    expect(box().value).toBe("Pilies g. 8, 01403 Vilnius");
    expect(screen.queryByRole("option")).toBeNull();
    await wait();
    // Picked, not typed: nothing more to ask
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it("a street waits for its number, then looks in the same town", async () => {
    const mock = service(answer(street), answer({ ...house, housenumber: "9" }));
    renderWithIntl(<Address />);
    type("pilies");
    await wait();
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    expect(box().getAttribute("aria-activedescendant")).toBe(screen.getByRole("option").id);
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(box().value).toBe("Pilies g. ");
    expect(screen.getByText("Add the building number")).toBeTruthy();
    type("Pilies g. 9");
    await wait();
    expect(new URL(String(mock.mock.calls[1]?.[0])).searchParams.get("q")).toBe(
      "Pilies g. 9, Vilnius",
    );
    expect(screen.getByRole("option").textContent).toContain("Pilies g. 9");
  });

  it("offers nothing once the whole address is typed: the button below stays free", async () => {
    const mock = service(answer(street), answer({ ...house, postcode: "01403" }));
    renderWithIntl(<Address />);
    // A street alone still needs its number
    type("Pilies g.");
    await wait();
    expect(screen.getByRole("option")).toBeTruthy();
    type("pilies g. 8, 01403 vilnius");
    await wait();
    expect(mock).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("option")).toBeNull();
  });

  it("Escape closes it, and a service that is down is never in the way", async () => {
    service(answer(street), new Error("offline"));
    renderWithIntl(<Address />);
    type("pilies");
    await wait();
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(screen.queryByRole("option")).toBeNull();
    type("pilies g");
    await wait();
    expect(screen.queryByRole("option")).toBeNull();
    expect(box().value).toBe("pilies g");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("switched off, it is a plain box that asks nobody", async () => {
    const mock = service();
    renderWithIntl(<Address on={null} />);
    type("pilies 8");
    await wait();
    expect(mock).not.toHaveBeenCalled();
    expect(box().getAttribute("role")).toBeNull();
    expect(box().autocomplete).toBe("street-address");
  });

  it("has no accessibility violations with the list open", async () => {
    service(answer(house));
    const { container } = renderWithIntl(<Address />);
    type("pilies 8");
    await wait();
    vi.useRealTimers();
    expect((await axe(container)).violations).toEqual([]);
  });
});
