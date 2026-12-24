import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const project = readFileSync(new URL("../project.yml", import.meta.url), "utf8");
const targets = /^targets:\n(.*?)^schemes:/ms.exec(project)?.[1] ?? "";
const blocks = targets.split(/^ {2}(?=\w+:\n)/m).filter((block) => /^\w+:\n/.test(block));

describe("iPhone only", () => {
  it("finds the app, the App Clip and their two order cards", () => {
    expect(blocks.map((block) => block.split(":")[0])).toEqual([
      "Ordorago",
      "OrdoragoClip",
      "OrdoragoLiveActivity",
      "OrdoragoAppLiveActivity",
    ]);
  });

  // XcodeGen gives each iOS target "1,2" (iPhone and iPad), which beats the project's setting.
  // Apple never lets a released app drop iPad again.
  it.each(blocks.map((block) => [block.split(":")[0], block]))("%s", (_name, block) => {
    expect(block).toMatch(/^ {8}TARGETED_DEVICE_FAMILY: "1"$/m);
  });
});
