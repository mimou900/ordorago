import { act, fireEvent, screen } from "@testing-library/react";
import { axe } from "vitest-axe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "../../../../test/render";
import { CounterScreen, type CounterTexts } from "./CounterScreen";

const KEY = "c".repeat(43);
const info = {
  device: { id: "d2", name: "TV", mode: "counter" },
  counterCode: "demqr234",
  branch: {
    id: "b1",
    name: "Kepykla",
    pickupText: "",
    defaultLocale: "lt",
    logoUrl: null,
    settings: { numberFormat: { kind: "range", min: 1, max: 999 }, languages: ["lt", "en"] },
  },
};
const texts: Record<string, CounterTexts> = {
  lt: {
    title: "Paruošta atsiimti",
    preparing: "Ruošiama",
    empty: "Numeriai pasirodys čia",
    emptyLede: "Nuskenuokite kodą.",
    scan: "Nuskenuokite ir sekite užsakymą",
    first: "Scan to get your number",
    noApp: "Be programėlės",
  },
  en: {
    title: "Ready for collection",
    preparing: "Being prepared",
    empty: "Numbers appear here when orders are ready",
    emptyLede: "Scan the code to follow your order on your phone.",
    scan: "Scan to follow your order",
    first: "Scan to get your number",
    noApp: "No app",
  },
};

/** The API: device info, then a counter stream the test can push lists into. */
function fakeApi(first: string[] = [], more: object = {}) {
  let push: (numbers: string[], preparing?: string[]) => void = () => {};
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const path = new URL(url).pathname;
      if (path === "/v1/device") return Response.json({ ...info, ...more });
      if (path === "/v1/device/counter") {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const write = (numbers: string[], preparing?: string[]) =>
              controller.enqueue(
                new TextEncoder().encode(
                  `event: numbers\ndata: ${JSON.stringify({ numbers, preparing })}\n\n`,
                ),
              );
            // The API sends the current list as soon as the stream opens
            write(first);
            push = write;
          },
        });
        return new Response(stream, { status: 200 });
      }
      return Response.json({ code: "not_found" }, { status: 404 });
    }),
  );
  return (numbers: string[], preparing?: string[]) => act(async () => push(numbers, preparing));
}

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("ordorago:device-key", KEY);
});
afterEach(() => vi.unstubAllGlobals());

describe("counter screen", () => {
  it("shows the restaurant's own dish and name; the location's name with an older API", async () => {
    fakeApi(["34"], {
      restaurant: {
        name: "Kebabinė Užupis",
        look: { foodKind: "kebab", also: [], dish: null, tint: null },
      },
    });
    const { container, unmount } = renderWithIntl(<CounterScreen texts={texts} />);
    expect(await screen.findByText("Kebabinė Užupis")).toBeTruthy();
    expect(container.querySelector(".counter-dish svg")).toBeTruthy();
    unmount();
    fakeApi(["34"]);
    renderWithIntl(<CounterScreen texts={texts} />);
    expect(await screen.findByText("Kepykla")).toBeTruthy();
  });

  it("speaks the location's languages, shows the QR, and asks once for sound", async () => {
    fakeApi();
    const { container } = renderWithIntl(<CounterScreen texts={texts} />);
    await vi.waitFor(() => expect(screen.getByText("Paruošta atsiimti")).toBeTruthy());
    expect(screen.getByText("Numeriai pasirodys čia")).toBeTruthy();
    expect(screen.getByText("Numbers appear here when orders are ready")).toBeTruthy();
    expect(screen.getByText("Nuskenuokite ir sekite užsakymą")).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "QR code to follow your order" }).getAttribute("src"),
    ).toBe("/qr/demqr234");
    const sound = screen.getByRole("button", { name: /Tap to turn on the sound/ });
    fireEvent.click(sound);
    expect(screen.queryByRole("button", { name: /Tap to turn on the sound/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Sound on. Mute" })).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
  });

  const tiles = (selector: string) =>
    [...document.querySelectorAll(selector)].map((tile) => tile.textContent);

  it("shows the newest READY number first and reads the ready list out", async () => {
    const send = fakeApi();
    const { container } = renderWithIntl(<CounterScreen texts={texts} />);
    await vi.waitFor(() => expect(screen.getByText("Paruošta atsiimti")).toBeTruthy());
    await send(["034", "036"], ["037", "038"]);
    expect(tiles(".counter-number")).toEqual(["036", "034"]);
    expect(screen.getByText("Ready orders: 034, 036")).toBeTruthy();
    expect(screen.getByText("Ready for collection")).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
    // No lime anywhere when nothing is ready
    await send([], ["037"]);
    expect(tiles(".counter-number")).toEqual([]);
  });

  it("shows the numbers being prepared, also while none is ready", async () => {
    const send = fakeApi();
    renderWithIntl(<CounterScreen texts={texts} />);
    await vi.waitFor(() => expect(screen.getByText("Paruošta atsiimti")).toBeTruthy());
    await send([], ["037", "038"]);
    expect(tiles(".counter-preparing li")).toEqual(["037", "038"]);
    expect(screen.getByText("Orders being prepared: 037, 038")).toBeTruthy();
    expect(screen.getByText("Ruošiama")).toBeTruthy();
    expect(screen.getByText("Numeriai pasirodys čia")).toBeTruthy();
  });

  it("works with an API that doesn't send the ones being prepared yet", async () => {
    const send = fakeApi();
    renderWithIntl(<CounterScreen texts={texts} />);
    await vi.waitFor(() => expect(screen.getByText("Paruošta atsiimti")).toBeTruthy());
    await send(["034"]);
    expect(tiles(".counter-number")).toEqual(["034"]);
    expect(tiles(".counter-preparing li")).toEqual([]);
  });

  it("in a rush keeps every place full and counts the rest", async () => {
    const send = fakeApi();
    renderWithIntl(<CounterScreen texts={texts} />);
    await vi.waitFor(() => expect(screen.getByText("Paruošta atsiimti")).toBeTruthy());
    const nums = Array.from({ length: 60 }, (_, i) => String(i + 1).padStart(3, "0"));
    await send(nums.slice(0, 21), nums.slice(21));
    expect(tiles(".counter-number")).toHaveLength(18);
    expect(tiles(".counter-more")).toEqual(["+3"]);
    expect(tiles(".counter-preparing li")).toHaveLength(18);
    expect(tiles(".counter-preparing li").at(-1)).toBe("+22");
  });
});
