// Encryption for customer reach data (CLAUDE.md rule 4): push subscriptions are sealed with
// AES-256-GCM before they reach the database, so a leaked table gives no usable endpoint.
// Format: "v1.<12-byte nonce>.<ciphertext + 16-byte tag>", both base64url.
import {
  createHmac,
  createCipheriv,
  createDecipheriv,
  randomBytes,
  type KeyObject,
  createSecretKey,
  timingSafeEqual,
} from "node:crypto";

const VERSION = "v1";
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

/** The key from the environment: 32 random bytes in base64url. */
export function secretKey(base64url: string): KeyObject {
  const bytes = Buffer.from(base64url, "base64url");
  if (bytes.length !== 32) throw new Error("The encryption key must be 32 bytes in base64url");
  return createSecretKey(bytes);
}

/**
 * The bytes for one call. Supabase's runtime refuses a KeyObject in createCipheriv ("expected
 * typed ArrayBufferView"), so the ciphers get bytes; the rest of the code keeps the KeyObject,
 * which never prints its value.
 */
const bytesOf = (key: KeyObject) => key.export();

/** Ciphertext and tag, in one piece. */
function encrypt(key: KeyObject, nonce: Buffer, plain: Buffer): Buffer {
  const cipher = createCipheriv("aes-256-gcm", bytesOf(key), nonce);
  return Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
}

export function sealSecret(key: KeyObject, plain: string): string {
  const nonce = randomBytes(NONCE_BYTES);
  const body = encrypt(key, nonce, Buffer.from(plain, "utf8"));
  return `${VERSION}.${nonce.toString("base64url")}.${body.toString("base64url")}`;
}

/** Throws if the value was changed, sealed with another key or is not in this format. */
export function openSecret(key: KeyObject, sealed: string): string {
  const [version, nonceText, bodyText, extra] = sealed.split(".");
  if (version !== VERSION || !nonceText || !bodyText || extra !== undefined) {
    throw new Error("Not a sealed value");
  }
  const nonce = Buffer.from(nonceText, "base64url");
  const body = Buffer.from(bodyText, "base64url");
  if (nonce.length !== NONCE_BYTES || body.length < TAG_BYTES)
    throw new Error("Not a sealed value");
  const decipher = createDecipheriv("aes-256-gcm", bytesOf(key), nonce);
  decipher.setAuthTag(body.subarray(body.length - TAG_BYTES));
  const plain = Buffer.concat([
    decipher.update(body.subarray(0, body.length - TAG_BYTES)),
    decipher.final(),
  ]);
  // final() checks the tag in Node, but not in Supabase's runtime (measured 2026-12-26). Sealing
  // the result again with the same nonce gives the same bytes only if the tag was right.
  if (!timingSafeEqual(encrypt(key, nonce, plain), body)) throw new Error("Not a sealed value");
  return plain.toString("utf8");
}

/**
 * A one-way, keyed hash of a push endpoint (base64url, 43 characters), so the same phone can
 * be found across orders without decrypting anything. The HMAC key is derived from the
 * encryption key for this purpose only (key separation).
 */
export function endpointHash(key: KeyObject, endpoint: string): string {
  const derived = createHmac("sha256", bytesOf(key)).update("ordorago/endpoint-hash/v1").digest();
  return createHmac("sha256", derived).update(endpoint, "utf8").digest("base64url");
}
