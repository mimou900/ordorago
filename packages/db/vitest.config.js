import { defineConfig, mergeConfig } from "vitest/config";
import base from "@ordorago/config/vitest";

export default mergeConfig(
  base,
  defineConfig({
    test: {
      globalSetup: ["./test/global-setup.ts"],
      testTimeout: 20_000,
      hookTimeout: 60_000,
      coverage: {
        provider: "v8",
        include: ["src/**/*.ts"],
        exclude: ["src/index.ts", "src/schema.ts"],
        // The order writer enforces CLAUDE.md rule 2: every branch is tested
        thresholds: {
          "src/orders.ts": { lines: 100, branches: 100, functions: 100, statements: 100 },
          "src/retention.ts": { lines: 100, branches: 100, functions: 100, statements: 100 },
          "src/qr.ts": { lines: 100, branches: 100, functions: 100, statements: 100 },
        },
      },
    },
  }),
);
