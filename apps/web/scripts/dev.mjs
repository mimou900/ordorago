// `pnpm dev`: Next.js plus the customer script rebuilt whenever view.ts or client.ts change.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const children = [
  spawn(process.execPath, ["scripts/build-customer-client.mjs", "--watch"], { stdio: "inherit" }),
  spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "--port", "3000"], {
    stdio: "inherit",
  }),
];
const stop = () => children.forEach((child) => child.kill());
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
for (const child of children) child.on("exit", (code) => (process.exitCode ||= code ?? 0));
