// Starts both bundles the way Supabase does, in Node with the few things of Deno they use: a
// missing dependency or a broken bundle shows up here, not on the live server. No database.
//   pnpm --filter @ordorago/functions bundle && pnpm --filter @ordorago/functions check
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";

const secret = () => randomBytes(32).toString("base64url");
Object.assign(process.env, {
  NODE_ENV: "development",
  SUPABASE_DB_URL: "postgresql://postgres:x@127.0.0.1:1/postgres",
  POOLER_HOST: "127.0.0.1",
  PROXY_SECRET: secret(),
  JOBS_SECRET: secret(),
  BETTER_AUTH_SECRET: secret(),
  BETTER_AUTH_URL: "http://127.0.0.1:4000",
  WEB_URL: "http://127.0.0.1:3000",
});

let handler;
globalThis.Deno = {
  serve: (h) => (handler = h),
  connect: () => Promise.reject(new Error("no database here")),
};
globalThis.EdgeRuntime = { waitUntil: () => {} };

async function load(name) {
  handler = undefined;
  const bundle = new URL(`../../../supabase/functions/${name}/index.js`, import.meta.url);
  // The bundle gives itself an address that Windows doesn't take
  const copy = new URL("check.js", bundle);
  writeFileSync(copy, readFileSync(bundle, "utf8").replace("file:///app/index.js", bundle.href));
  try {
    await import(copy.href);
  } finally {
    rmSync(copy);
  }
  assert.ok(handler, `${name} serves nothing`);
  return handler;
}
const ask = async (serve, path, init) =>
  (await serve(new Request(`http://edge${path}`, init))).status;

const api = await load("api");
const door = {
  "x-ordorago-proxy": process.env.PROXY_SECRET,
  "x-vercel-forwarded-for": "192.0.2.1",
};
assert.equal(await ask(api, "/api/health", { headers: door }), 200);
assert.equal(await ask(api, "/api/health"), 404, "the api answers without its secret");

const jobs = await load("jobs");
const post = (headers) => ask(jobs, "/jobs", { method: "POST", headers });
assert.equal(await post({}), 404, "jobs answers without its secret");
assert.equal(await post({ "x-ordorago-jobs": process.env.JOBS_SECRET }), 202);
console.log("both functions start, answer, and stay shut without their secret");
process.exit(0);
