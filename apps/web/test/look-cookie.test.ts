// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { rememberedLook, rememberLook } from "../src/owner/look-cookie";

const read = (name: string) => {
  const found = document.cookie.split("; ").find((c) => c.startsWith(`${name}=`));
  return found ? decodeURIComponent(found.slice(name.length + 1)) : undefined;
};

describe("the look this device remembers", () => {
  it("keeps what the owner chose, for that restaurant only", () => {
    const look = {
      foodKind: "other" as const,
      also: [],
      dish: "Crêpes; & co",
      tint: "other" as const,
    };
    rememberLook("a1", look);
    expect(rememberedLook("a1", read)).toEqual(look);
    expect(rememberedLook("b2", read)).toBeNull();
  });

  it("ignores anything that is not a look", () => {
    for (const value of ["", "nonsense", "{}", '{"foodKind":"<script>"}', undefined]) {
      expect(rememberedLook("a1", () => value)).toBeNull();
    }
  });
});
