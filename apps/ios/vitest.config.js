import { defineConfig, mergeConfig } from "vitest/config";
import base from "@ordorago/config/vitest";

export default mergeConfig(base, defineConfig({ test: { include: ["scripts/**/*.test.ts"] } }));
