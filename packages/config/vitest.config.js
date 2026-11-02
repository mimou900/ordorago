import { defineConfig } from "vitest/config";

/** Base Vitest config. Packages merge it with mergeConfig from "vitest/config". */
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    environment: "node",
    passWithNoTests: false,
  },
});
