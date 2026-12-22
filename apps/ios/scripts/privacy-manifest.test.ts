import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Each declared data type as "type linked/not-linked tracking/no-tracking purposes". */
function declared(target: string): string[] {
  const xml = readFileSync(new URL(`../${target}/PrivacyInfo.xcprivacy`, import.meta.url), "utf8");
  const entry =
    /<key>NSPrivacyCollectedDataType<\/key>\s*<string>NSPrivacyCollectedDataType(\w+)<\/string>\s*<key>NSPrivacyCollectedDataTypeLinked<\/key>\s*<(true|false)\/>\s*<key>NSPrivacyCollectedDataTypeTracking<\/key>\s*<(true|false)\/>\s*<key>NSPrivacyCollectedDataTypePurposes<\/key>\s*<array>(.*?)<\/array>/gs;
  return [...xml.matchAll(entry)].map(([, type, linked, tracking, purposes = ""]) => {
    const why = [...purposes.matchAll(/Purpose(\w+)</g)].map((match) => match[1]).join("+");
    return `${type} linked=${linked} tracking=${tracking} ${why}`;
  });
}

describe("privacy manifests", () => {
  // The answers given in App Store Connect: docs/app-store-listing.md, "App Privacy"
  it.each(["App", "Clip"])("%s declares what App Store Connect says", (target) => {
    expect(declared(target)).toEqual([
      "DeviceID linked=true tracking=false AppFunctionality",
      "OtherDataTypes linked=false tracking=false AppFunctionality+Analytics",
    ]);
  });
});
