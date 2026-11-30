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
    empty: "Numeriai pasirodys čia",
    emptyLede: "Nuskenuokite kodą.",
    scan: "Nuskenuokite ir sekite užsakymą",
    noApp: "Be programėlės",
  },
  en: {
    title: "Ready for collection",
    empty: "Numbers appear here when orders are ready",
    emptyLede: "Scan the code to follow your order on your phone.",
    scan: "Scan to follow your order",
    noApp: "No app",
  },
};

/** The API: device info, then a counter stream the test can push lists into. */
function fakeApi(first: string[] = []) {
  let push: (numbers: string[]) => void = () => {};
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const path = new URL(url).pathname;
      if (path === "/v1/device") return Response.json(info);
      if (path === "/v1/device/counter") {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const write = (numbers: string[]) =>
              controller.enqueue(
                new TextEncoder().encode(
                  `event: numbers\ndata: ${JSON.stringify({ numbers })}\n\n`,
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
  return (numbers: string[]) => act(async () => push(numbers));
}

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("ordorago:device-key", KEY);
});
afterEach(() => vi.unstubAllGlobals());

describe("counter screen", () => {
  it("speaks the location's languages, shows the QR, and asks once for sound", async () => {
    const send = fakeApi();
    const { container } = renderWithIntl(<CounterScreen texts={texts} />);
    await vi.waitFor(() => expect(screen.getByText("Paruošta atsiimti")).toBeTruthy());
    expect(screen.getByText("Ready for collection")).toBeTruthy();
    expect(screen.getByText("Numeriai pasirodys čia")).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "QR code to follow your order" }).getAttribute("src"),
    ).toBe("/qr/demqr234");
    const sound = screen.getByRole("button", { name: /Tap to turn on the sound/ });
    fireEvent.click(sound);
    expect(screen.queryByRole("button", { name: /Tap to turn on the sound/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Sound on. Mute" })).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
  });

  it("shows READY numbers in lime tiles, oldest first, read out as a list", async () => {
    const send = fakeApi();
    renderWithIntl(<CounterScreen texts={texts} />);
    await vi.waitFor(() => expect(screen.getByText("Paruošta atsiimti")).toBeTruthy());
    await send(["034", "036"]);
    const tiles = [...document.querySelectorAll(".counter-number")].map((t) => t.textContent);
    expect(tiles).toEqual(["034", "036"]);
    expect(screen.getByText("Ready orders: 034, 036")).toBeTruthy();
    // No lime anywhere when nothing is ready
    await send([]);
    await vi.waitFor(() => expect(document.querySelectorAll(".counter-number")).toHaveLength(0));
  });

  it("past 18 numbers keeps the oldest and says how many more", async () => {
    const send = fakeApi();
    renderWithIntl(<CounterScreen texts={texts} />);
    await vi.waitFor(() => expect(screen.getByText("Paruošta atsiimti")).toBeTruthy());
    await send(Array.from({ length: 21 }, (_, i) => String(i + 1).padStart(3, "0")));
    expect(document.querySelectorAll(".counter-number")).toHaveLength(18);
    expect(screen.getByText("+3 more")).toBeTruthy();
  });
});
