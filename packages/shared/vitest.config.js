import { defineConfig, mergeConfig } from "vitest/config";
import base from "@ordorago/config/vitest";

export default mergeConfig(
  base,
  defineConfig({
    test: {
      coverage: {
        provider: "v8",
        include: ["src/**/*.ts"],
        exclude: ["src/**/*.test.ts", "src/**/index.ts"],
        // The order state machine is the core of the product: every branch is tested
        thresholds: {
          "src/orders/**": { lines: 100, branches: 100, functions: 100, statements: 100 },
          "src/number-format.ts": { lines: 100, branches: 100, functions: 100, statements: 100 },
        },
      },
    },
  }),
);
