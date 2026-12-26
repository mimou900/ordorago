import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { draw } from "@/owner/look";
import { bodyOf, mockApi, renderWithIntl } from "../../../../test/render";
import { LogoEditor } from "./LogoEditor";
import { behind, place } from "./picture";

afterEach(() => vi.unstubAllGlobals());
const file = new File(["x"], "logo.png", { type: "image/png" });
const show = (
  url: string | null,
  open = vi.fn(async () => ({ draw: (z: number) => `data:image/png;base64,Z${z * 100}` })),
) =>
  renderWithIntl(
    <LogoEditor orgId="o1" name="Kebabas Jonas" look={draw(null)} url={url} open={open} />,
  );
const pick = () =>
  fireEvent.change(screen.getByLabelText("Choose a picture", { selector: "input" }), {
    target: { files: [file] },
  });

describe("the restaurant's own logo", () => {
  it("is seen on a customer's phone first, sized with one slider, then saved", async () => {
    const fetchMock = mockApi({
      status: 200,
      body: { url: "https://api/logo.png", allowed: true },
    });
    const { container } = show(null);
    expect(container.querySelector("image")).toBeNull();
    pick();
    const size = await screen.findByRole("slider", { name: "Size" });
    expect(container.querySelector("image")?.getAttribute("href")).toContain("Z100");
    expect((await axe(container)).violations).toEqual([]);
    fireEvent.change(size, { target: { value: "1.5" } });
    expect(container.querySelector("image")?.getAttribute("href")).toContain("Z150");
    fireEvent.click(screen.getByRole("button", { name: "Use this logo" }));
    expect(await screen.findByRole("heading", { name: "Your customers see it now" })).toBeTruthy();
    expect(bodyOf(fetchMock.mock.calls[0] ?? [])).toEqual({ png: "Z150" });
    expect(screen.getByRole("link", { name: "Go on" }).getAttribute("href")).toBe("/owner");
  });

  it("says what to do when the file is not a picture, or it did not save", async () => {
    show(
      null,
      vi.fn(async () => Promise.reject(new Error("no"))),
    );
    pick();
    expect((await screen.findByRole("alert")).textContent).toContain("PNG or JPEG");
  });

  it("can be taken off again", async () => {
    const fetchMock = mockApi({ status: 200, body: { url: null, allowed: true } });
    const { container } = show("https://api/logo.png");
    expect(container.querySelector("image")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Take it off" }));
    await waitFor(() => expect(container.querySelector("image")).toBeNull());
    expect(bodyOf(fetchMock.mock.calls[0] ?? [])).toEqual({ png: null });
  });
});

describe("drawing it on the square", () => {
  it("fits a logo without background inside the circle, and fills it with one that has", () => {
    const wide = place(300, 400, false, 1);
    expect(Math.hypot(wide.w, wide.h)).toBeCloseTo(256);
    expect(place(400, 200, true, 1)).toEqual({ x: 0, y: 64, w: 256, h: 128 });
  });

  it("puts a pale logo on Ink and any other on white", () => {
    expect(behind(Uint8ClampedArray.from([255, 255, 255, 255, 0, 0, 0, 0]))).toBe("#14161f");
    expect(behind(Uint8ClampedArray.from([200, 30, 30, 255]))).toBe("#ffffff");
    expect(behind(Uint8ClampedArray.from([0, 0, 0, 0]))).toBe("#ffffff");
  });
});
