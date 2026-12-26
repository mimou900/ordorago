import { LAUNCH_LOCALES } from "@ordorago/shared/locales";
import { fireEvent, screen } from "@testing-library/react";
import { axe } from "vitest-axe";
import { describe, expect, it } from "vitest";
import { renderWithIntl } from "../../test/render";
import { LanguagePicker } from "./LanguagePicker";

const open = () => fireEvent.click(screen.getByRole("button", { name: /English/ }));

describe("the language menu", () => {
  it("with three languages is only the three", () => {
    renderWithIntl(<LanguagePicker locales={["lt", "fr", "en"]} />);
    open();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("with all of them can be searched, by any name of the language", async () => {
    const { container } = renderWithIntl(<LanguagePicker locales={LAUNCH_LOCALES} />);
    open();
    expect(screen.getAllByRole("listitem")).toHaveLength(LAUNCH_LOCALES.length);
    expect((await axe(container)).violations).toEqual([]);
    for (const [typed, found] of [
      ["polish", "Polski"],
      ["lietuviu", "Lietuvių"],
      ["ar", "العربية"],
    ] as const) {
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: typed } });
      expect(screen.getAllByRole("listitem").map((l) => l.textContent)).toEqual([
        expect.stringContaining(found),
      ]);
    }
  });
});
