// One file per function, as Supabase runs them: it reads neither our workspace nor TypeScript
// sources outside its folder. Node's own modules keep their names with the `node:` prefix.
import { builtinModules } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const builtin = new Set(builtinModules);

/** Globals that Node gives and Deno keeps in modules; libraries expect them. */
const banner = `import { createRequire as __createRequire } from "node:module";
import __process from "node:process";
import { Buffer as __Buffer } from "node:buffer";
import * as __timers from "node:timers";
const require = __createRequire("file:///app/index.js");
const __dirname = "/app";
const __filename = "/app/index.js";
globalThis.process ??= __process;
globalThis.Buffer ??= __Buffer;
globalThis.global ??= globalThis;
globalThis.setImmediate ??= __timers.setImmediate;
globalThis.clearImmediate ??= __timers.clearImmediate;`;

/** Both functions, or one other file: `bundle.mjs <from> <to>` (scripts/runtime.mjs). */
const [from, to] = process.argv.slice(2);
const files =
  from && to
    ? [[from, to]]
    : ["api", "jobs"].map((name) => [
        at(`../src/${name}.ts`),
        at(`../../../supabase/functions/${name}/index.js`),
      ]);

await Promise.all(
  files.map(([entry, outfile]) =>
    build({
      entryPoints: [entry],
      outfile,
      bundle: true,
      platform: "node",
      format: "esm",
      target: "es2022",
      minify: true,
      // Error names are read by the libraries, and make the logs readable
      keepNames: true,
      legalComments: "none",
      external: ["pg-native"],
      banner: { js: banner },
      plugins: [
        {
          name: "node-prefix",
          setup: (b) =>
            b.onResolve({ filter: /^[a-z_/0-9]+$/ }, ({ path }) =>
              builtin.has(path) ? { path: `node:${path}`, external: true } : null,
            ),
        },
      ],
      logLevel: "warning",
    }),
  ),
);
