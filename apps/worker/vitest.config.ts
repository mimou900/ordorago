import { defineConfig, mergeConfig } from "vitest/config";
import base from "@ordorago/config/vitest";

export default mergeConfig(
  base,
  defineConfig({
    test: {
      globalSetup: ["./test/global-setup.ts"],
      testTimeout: 20_000,
      // The test files share one database and its outbox, so they run one after another
      fileParallelism: false,
      hookTimeout: 60_000,
      coverage: {
        provider: "v8",
        include: ["src/**/*.ts"],
        exclude: ["src/main.ts", "src/**/*.test.ts"],
        // The READY commit and the outbox reader carry CLAUDE.md rules 2 and 12
        thresholds: {
          "src/commit-ready.ts": { lines: 100, branches: 100, functions: 100, statements: 100 },
          "src/outbox.ts": { lines: 100, branches: 100, functions: 100, statements: 100 },
        },
      },
    },
  }),
);
