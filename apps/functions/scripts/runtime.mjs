// Checks the iPhone alerts inside Supabase's own runtime, in Docker. Some of its Node calls
// behave differently from Node's: one gave a signature that Apple refuses, without an error.
//   pnpm --filter @ordorago/functions runtime
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync, randomBytes, verify } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// The live project's version: its functions report "supabase-edge-runtime-1.75.0"
const IMAGE =
  "ghcr.io/supabase/edge-runtime:v1.75.0@sha256:8706ee9ed5bf91b2721929d59d1b1d2af6a20effdc9fa157ec77e5ad99dfca11";
const PORT = 9777;
const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8" }).trim();

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const pem = privateKey.export({ type: "pkcs8", format: "pem" });
// Throwaway values with the right shape
const settings = {
  APNS_KEY_ID: "ABC123DEFG",
  APNS_TEAM_ID: "TEAM123456",
  APNS_PRIVATE_KEY: Buffer.from(pem).toString("base64"),
  PUSH_ENCRYPTION_KEY: randomBytes(32).toString("base64url"),
  VAPID_PUBLIC_KEY: randomBytes(65).toString("base64url"),
  VAPID_PRIVATE_KEY: randomBytes(32).toString("base64url"),
  VAPID_SUBJECT: "mailto:check@example.com",
};

const folder = mkdtempSync(join(tmpdir(), "ordorago-runtime-"));
let container;
try {
  execFileSync(process.execPath, [
    at("bundle.mjs"),
    at("../test/runtime/alerts.ts"),
    join(folder, "index.js"),
  ]);
  container = docker(
    ...["run", "-d", "--rm", "-p", `127.0.0.1:${PORT}:9000`, "-v", `${folder}:/check:ro`],
    ...Object.entries(settings).flatMap(([name, value]) => ["-e", `${name}=${value}`]),
    ...[IMAGE, "start", "--main-service", "/check"],
  );
  let answer;
  for (let i = 0; i < 40 && !answer; i++) {
    await new Promise((done) => setTimeout(done, 500));
    answer = await fetch(`http://127.0.0.1:${PORT}/`).catch(() => undefined);
  }
  assert.ok(answer, "the runtime did not start");
  const text = await answer.text();
  assert.equal(answer.status, 200, text);

  const [head, body, signature] = JSON.parse(text).authorization.slice("bearer ".length).split(".");
  const raw = Buffer.from(signature, "base64url");
  assert.equal(raw.length, 64, "Apple wants the two numbers of the signature, 64 bytes");
  assert.ok(
    verify(
      "sha256",
      Buffer.from(`${head}.${body}`),
      { key: publicKey, dsaEncoding: "ieee-p1363" },
      raw,
    ),
    "the signature is wrong",
  );
  console.log("Supabase's runtime takes the alert settings and signs for Apple");
} finally {
  if (container) docker("stop", "-t", "1", container);
  rmSync(folder, { recursive: true, force: true });
}
