import { expect, it } from "vitest";
import { checkId } from "./check-link";

it("takes a restaurant's id and nothing else, so a link can't lead elsewhere", () => {
  const id = "00000000-0000-4000-8000-000000000000";
  expect(checkId(id)).toBe(id);
  for (const bad of [undefined, "", "//evil.example", `${id}/../x`, `${id}\n`, [id]]) {
    expect(checkId(bad)).toBeNull();
  }
});
