// Checks our encryption and signing inside Supabase's own runtime, in Docker: iPhone and
// browser alerts, the sealed phone addresses, Stripe's signature and logos. Some of its Node
// calls behave differently from Node's: one gave a signature that Apple refuses, without an
// error, one refused our key, and one ignored its size limit. So Node checks every result here.
//   pnpm --filter @ordorago/functions runtime
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  createCipheriv,
  createDecipheriv,
  createECDH,
  createHmac,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  verify,
} from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

// The live project's version: its functions report "supabase-edge-runtime-1.75.0"
const IMAGE =
  "ghcr.io/supabase/edge-runtime:v1.75.0@sha256:8706ee9ed5bf91b2721929d59d1b1d2af6a20effdc9fa157ec77e5ad99dfca11";
const PORT = 9777;
const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8" }).trim();
const worker = createRequire(at("../../worker/package.json"));
const webpush = worker("web-push");
const ece = createRequire(worker.resolve("web-push"))("http_ece");

// Throwaway values with the right shape
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const pem = privateKey.export({ type: "pkcs8", format: "pem" });
const vapid = webpush.generateVAPIDKeys();
const sealing = randomBytes(32);
const settings = {
  APNS_KEY_ID: "ABC123DEFG",
  APNS_TEAM_ID: "TEAM123456",
  APNS_PRIVATE_KEY: Buffer.from(pem).toString("base64"),
  PUSH_ENCRYPTION_KEY: sealing.toString("base64url"),
  VAPID_PUBLIC_KEY: vapid.publicKey,
  VAPID_PRIVATE_KEY: vapid.privateKey,
  VAPID_SUBJECT: "mailto:check@example.com",
};

// What the runtime is given: an address sealed by Node, a phone and a Stripe event
const nonce = randomBytes(12);
const cipher = createCipheriv("aes-256-gcm", sealing, nonce);
const box = Buffer.concat([cipher.update("from Node"), cipher.final(), cipher.getAuthTag()]);
const seal = (bytes) => `v1.${nonce.toString("base64url")}.${bytes.toString("base64url")}`;
const changed = Buffer.from(box);
changed[0] ^= 1;
const phone = createECDH("prime256v1");
phone.generateKeys();
const auth = randomBytes(16);
const time = Math.floor(Date.now() / 1000);
const event = '{"id":"evt_check"}';
const secret = "whsec_check";
const signature = createHmac("sha256", secret).update(`${time}.${event}`).digest("hex");
const part = (type, data) => {
  const size = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  return Buffer.concat([size, Buffer.from(type), data, Buffer.alloc(4)]);
};
const picture = (packed) => {
  const head = Buffer.from([0, 0, 1, 0, 0, 0, 1, 0, 8, 0, 0, 0, 0]); // 256 x 256, grey
  const start = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const parts = [part("IHDR", head), part("IDAT", packed), part("IEND", Buffer.alloc(0))];
  return Buffer.concat([start, ...parts]).toString("base64");
};
const pixels = Buffer.alloc(257 * 256);
const logos = [
  picture(deflateSync(pixels)),
  picture(Buffer.concat([deflateSync(pixels), Buffer.from("a hidden file")])),
  picture(deflateSync(pixels.subarray(1))),
  picture(deflateSync(pixels).subarray(0, -2)),
  picture(deflateSync(Buffer.alloc(100e6))),
];
const given = {
  logos,
  sealed: seal(box),
  tampered: seal(changed),
  subscription: {
    endpoint: "https://web.push.apple.com/check",
    keys: { p256dh: phone.getPublicKey("base64url"), auth: auth.toString("base64url") },
  },
  stripe: { body: event, header: `t=${time},v1=${signature}`, secret },
};

/** ES256, as Apple and the browsers' push services check it. */
function assertSigned(jwt, key, who) {
  const [head, body, signed] = jwt.split(".");
  const raw = Buffer.from(signed, "base64url");
  assert.equal(raw.length, 64, `${who}: the two numbers of the signature, 64 bytes`);
  assert.ok(
    verify("sha256", Buffer.from(`${head}.${body}`), { key, dsaEncoding: "ieee-p1363" }, raw),
    `${who}: the signature is wrong`,
  );
}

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
    const init = { method: "POST", body: JSON.stringify(given) };
    answer = await fetch(`http://127.0.0.1:${PORT}/`, init).catch(() => undefined);
  }
  assert.ok(answer, "the runtime did not start");
  const text = await answer.text();
  assert.equal(answer.status, 200, text);
  const got = JSON.parse(text);

  assertSigned(got.apple.slice("bearer ".length), publicKey, "Apple");

  assert.equal(got.opened, "from Node");
  assert.equal(got.tamperedRefused, true, "a changed sealed value is opened");
  const [version, itsNonce, itsBox] = got.sealed.split(".");
  assert.equal(version, "v1");
  const sealed = Buffer.from(itsBox, "base64url");
  const open = createDecipheriv("aes-256-gcm", sealing, Buffer.from(itsNonce, "base64url"));
  open.setAuthTag(sealed.subarray(-16));
  assert.equal(open.update(sealed.subarray(0, -16)) + open.final("utf8"), "from the runtime");
  const derived = createHmac("sha256", sealing).update("ordorago/endpoint-hash/v1").digest();
  const { endpoint } = given.subscription;
  assert.equal(got.hash, createHmac("sha256", derived).update(endpoint).digest("base64url"));

  const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(got.push.authorization);
  assert.equal(k, vapid.publicKey);
  const point = Buffer.from(k, "base64url");
  const jwk = {
    ...{ kty: "EC", crv: "P-256" },
    x: point.subarray(1, 33).toString("base64url"),
    y: point.subarray(33).toString("base64url"),
  };
  assertSigned(jwt, createPublicKey({ key: jwk, format: "jwk" }), "Browser alerts");
  const message = ece.decrypt(Buffer.from(got.push.body, "base64url"), {
    ...{ version: "aes128gcm", privateKey: phone, authSecret: auth.toString("base64url") },
  });
  assert.equal(message.toString(), "Ready 42");

  assert.deepEqual(
    got.logos,
    [true, false, false, false, false],
    "logos: good, hidden, short, cut, huge",
  );

  assert.equal(got.stripe, true, "a real Stripe event is refused");
  assert.equal(got.forged, false, "a changed Stripe event is taken");
  console.log("Supabase's runtime encrypts and signs like Node: alerts, addresses, Stripe, logos");
} finally {
  if (container) docker("stop", "-t", "1", container);
  rmSync(folder, { recursive: true, force: true });
}
