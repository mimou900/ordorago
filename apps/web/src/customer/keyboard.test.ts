import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { keepTypingInSight } from "./keyboard";

// A phone 800 px tall whose keyboard covers the lower 350
class View extends EventTarget {
  height = 800;
  offsetTop = 0;
  scale = 1;
}
let view: View;
let stop: () => void;
const scrollBy = vi.fn();
const room = () => document.documentElement.style.getPropertyValue("--keyboard");

function box(top: number, type = "text") {
  const input = document.createElement("input");
  input.type = type;
  input.getBoundingClientRect = () => ({ top, bottom: top + 56, height: 56 }) as DOMRect;
  document.body.append(input);
  return input;
}
function keyboard(height: number) {
  view.height = 800 - height;
  view.dispatchEvent(new Event("resize"));
  vi.advanceTimersByTime(200);
}

beforeEach(() => {
  vi.useFakeTimers();
  view = new View();
  vi.stubGlobal("visualViewport", view);
  vi.stubGlobal("innerHeight", 800);
  vi.stubGlobal("scrollBy", scrollBy);
  stop = keepTypingInSight(window);
});
afterEach(() => {
  stop();
  document.body.replaceChildren();
  scrollBy.mockReset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("lifts a box the keyboard would cover, and gives the page room for it", () => {
  box(700).focus();
  keyboard(350);
  expect(room()).toBe("350px");
  const [{ top }] = scrollBy.mock.calls[0] as [{ top: number }];
  const now = 700 - top;
  expect(now).toBeGreaterThan(70);
  expect(now + 56).toBeLessThan(450 - 90);
});

it("leaves a box alone that is already in sight", () => {
  box(150).focus();
  keyboard(350);
  expect(scrollBy).not.toHaveBeenCalled();
});

it("follows to the next box while the keyboard stays up", () => {
  box(150).focus();
  keyboard(350);
  box(600).focus();
  vi.advanceTimersByTime(200);
  expect(scrollBy).toHaveBeenCalledOnce();
});

it("gives the room back when the keyboard goes", () => {
  box(700).focus();
  keyboard(350);
  keyboard(0);
  expect(room()).toBe("");
});

it("does nothing for buttons, small bars or a zoomed page", () => {
  box(700, "radio").focus();
  keyboard(350);
  box(700).focus();
  keyboard(60);
  view.scale = 2;
  keyboard(400);
  expect(scrollBy).not.toHaveBeenCalled();
  expect(room()).toBe("");
});

it("scrolls the list around the box before the page", () => {
  const list = document.createElement("div");
  list.style.overflowY = "auto";
  Object.defineProperties(list, { scrollHeight: { value: 2000 }, clientHeight: { value: 500 } });
  const input = box(700);
  document.body.append(list);
  list.append(input);
  input.focus();
  keyboard(350);
  expect(list.scrollTop).toBeGreaterThan(400);
  expect(scrollBy).not.toHaveBeenCalled();
});
