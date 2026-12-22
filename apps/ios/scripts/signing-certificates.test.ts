import { generateKeyPairSync, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { apiToken, madeByThisRun, type Certificate } from "./signing-certificates.ts";

const certificate = (
  id: string,
  certificateType = "DEVELOPMENT",
  displayName: string | null = "Created via API",
): Certificate => ({ id, attributes: { certificateType, displayName } });

describe("certificates to revoke after an upload", () => {
  it.each(["DEVELOPMENT", "IOS_DEVELOPMENT"])("takes the one this run made (%s)", (type) => {
    expect(madeByThisRun(["old"], [certificate("old", type), certificate("new", type)])).toEqual([
      "new",
    ]);
  });

  it("never takes one that was there before", () => {
    expect(madeByThisRun(["a", "b"], [certificate("a"), certificate("b")])).toEqual([]);
  });

  it("never takes a distribution certificate or a person's own", () => {
    expect(
      madeByThisRun(
        [],
        [
          certificate("store", "DISTRIBUTION"),
          certificate("managed", "DISTRIBUTION_MANAGED"),
          certificate("founder", "DEVELOPMENT", "A person"),
          certificate("unnamed", "DEVELOPMENT", null),
        ],
      ),
    ).toEqual([]);
  });
});

describe("App Store Connect token", () => {
  it("is signed as Apple expects and lasts ten minutes", () => {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const p8 = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const token = apiToken("KEY", "ISSUER", p8, new Date("2026-12-22T00:00:00Z"));
    const [header = "", payload = "", signature = ""] = token.split(".");
    const read = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString()) as unknown;
    expect(read(header)).toEqual({ alg: "ES256", kid: "KEY", typ: "JWT" });
    const iat = Date.parse("2026-12-22T00:00:00Z") / 1000;
    expect(read(payload)).toEqual({
      iss: "ISSUER",
      iat,
      exp: iat + 600,
      aud: "appstoreconnect-v1",
    });
    expect(
      verify(
        "sha256",
        Buffer.from(`${header}.${payload}`),
        { key: publicKey, dsaEncoding: "ieee-p1363" },
        Buffer.from(signature, "base64url"),
      ),
    ).toBe(true);
  });
});
