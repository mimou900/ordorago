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
        exclude: ["src/server.ts", "src/**/*.test.ts"],
        // Role rules decide who can touch which branch: every branch is tested
        thresholds: {
          "src/authz.ts": { lines: 100, branches: 100, functions: 100, statements: 100 },
        },
      },
    },
  }),
);
