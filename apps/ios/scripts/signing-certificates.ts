// Keeps the Apple account's signing certificates from piling up. Every TestFlight run
// starts on a new Mac, so Xcode asks Apple for a new development certificate, whose private
// key is gone when the Mac is. Apple allows only a few, then refuses to sign.
//
//   node scripts/signing-certificates.ts before <file>   note the certificates that exist
//   node scripts/signing-certificates.ts after <file>    revoke the ones this run added
//
// Nothing else may sign through the API key while a run is going (the workflow runs one at
// a time): a certificate made meanwhile would look like this run's.
//
// Reads ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_PATH (the .p8 file). Prints no secret.
import { createPrivateKey, sign } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const API = "https://api.appstoreconnect.apple.com/v1/certificates";

export type Certificate = {
  id: string;
  attributes: { certificateType: string; displayName: string | null };
};

/** Apple's two names for a development certificate. */
const DEVELOPMENT = ["DEVELOPMENT", "IOS_DEVELOPMENT"];

/** Only what this run made: new since `before`, for development, made through the API key. */
export function madeByThisRun(before: string[], now: Certificate[]): string[] {
  return now
    .filter(
      ({ id, attributes }) =>
        !before.includes(id) &&
        DEVELOPMENT.includes(attributes.certificateType) &&
        attributes.displayName === "Created via API",
    )
    .map(({ id }) => id);
}

/** App Store Connect's token: ES256, at most 20 minutes. */
export function apiToken(keyId: string, issuerId: string, p8: string, now: Date): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const seconds = Math.floor(now.getTime() / 1000);
  const body = `${part({ alg: "ES256", kid: keyId, typ: "JWT" })}.${part({
    iss: issuerId,
    iat: seconds,
    exp: seconds + 600,
    aud: "appstoreconnect-v1",
  })}`;
  const signature = sign("sha256", Buffer.from(body), {
    key: createPrivateKey(p8),
    dsaEncoding: "ieee-p1363",
  });
  return `${body}.${signature.toString("base64url")}`;
}

async function call(url: string, token: string, method = "GET"): Promise<Response> {
  const res = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Apple answered ${res.status} to ${method} certificates`);
  return res;
}

async function main(step: string | undefined, file: string | undefined) {
  const { ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH } = process.env;
  if (!ASC_KEY_ID || !ASC_ISSUER_ID || !ASC_KEY_PATH || !file) {
    throw new Error("Needs ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH and a file");
  }
  const token = apiToken(ASC_KEY_ID, ASC_ISSUER_ID, readFileSync(ASC_KEY_PATH, "utf8"), new Date());
  const { data, links } = (await (await call(`${API}?limit=200`, token)).json()) as {
    data: Certificate[];
    links?: { next?: string };
  };
  // An unseen old certificate must never pass for a new one
  if (links?.next) throw new Error("More than 200 certificates: the list is incomplete");
  if (step === "before") {
    writeFileSync(file, JSON.stringify(data.map(({ id }) => id)));
    console.log(`${data.length} certificate(s) before this run`);
  } else if (step === "after") {
    const before = JSON.parse(readFileSync(file, "utf8")) as string[];
    for (const { id, attributes } of data.filter(({ id }) => !before.includes(id))) {
      console.log(`New: ${id} ${attributes.certificateType} "${attributes.displayName}"`);
    }
    const mine = madeByThisRun(before, data);
    for (const id of mine) await call(`${API}/${id}`, token, "DELETE");
    console.log(`Revoked ${mine.length} certificate(s) made by this run`);
  } else {
    throw new Error('The step is "before" or "after"');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv[2], process.argv[3]);
}
