import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import eslintConfig from "../eslint.config.js";
import prettierConfig from "../prettier.config.js";

const tsconfig = JSON.parse(
  readFileSync(new URL("../tsconfig/base.json", import.meta.url), "utf8"),
) as { compilerOptions: Record<string, unknown> };

describe("tsconfig base", () => {
  it("keeps TypeScript strict", () => {
    expect(tsconfig.compilerOptions).toMatchObject({
      strict: true,
      noUncheckedIndexedAccess: true,
      exactOptionalPropertyTypes: true,
      verbatimModuleSyntax: true,
    });
  });
});

describe("eslint preset", () => {
  it("lints TypeScript with type-only imports enforced", () => {
    const rules = Object.assign({}, ...eslintConfig.map((c) => c.rules ?? {}));
    expect(rules["@typescript-eslint/consistent-type-imports"]).toBe("error");
    expect(rules["@typescript-eslint/no-explicit-any"]).toBeDefined();
  });

  it("ignores build output", () => {
    const ignores = eslintConfig.flatMap((c) => c.ignores ?? []);
    expect(ignores).toEqual(expect.arrayContaining(["**/dist/**", "**/.next/**"]));
  });
});

describe("prettier preset", () => {
  it("uses the repo formatting", () => {
    expect(prettierConfig).toMatchObject({ printWidth: 100, trailingComma: "all" });
  });
});
