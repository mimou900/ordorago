import { expect, it } from "vitest";
import { laterFrom, laterIn, putOff, putOffFrom } from "./put-off";

const read = (name: string) =>
  document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);

it("remembers the steps put off, for one location only", () => {
  expect(putOffFrom("p1", read)).toEqual([]);
  putOff("p1", "tablet");
  putOff("p1", "test");
  putOff("p1", "tablet");
  expect(putOffFrom("p1", read)).toEqual(["tablet", "test"]);
  expect(putOffFrom("p2", read)).toEqual([]);
});

it("ignores anything that is not a step that can wait", () => {
  expect(putOffFrom("p1", () => "live.tablet.<b>")).toEqual(["tablet"]);
});

it("the steps travel in the address, and only steps that can wait come back", () => {
  expect(laterIn(["tablet", "test"])).toBe("later=tablet.test");
  expect(laterFrom("tablet.test")).toEqual(["tablet", "test"]);
  expect(laterFrom("live.<b>")).toEqual([]);
  expect(laterFrom(["tablet"])).toEqual([]);
  expect(laterFrom(undefined)).toEqual([]);
});
