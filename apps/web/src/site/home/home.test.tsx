import { fireEvent, render, screen } from "@testing-library/react";
import { existsSync } from "node:fs";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import fr from "../../../messages/fr.json";
import lt from "../../../messages/lt.json";
import { renderWithIntl } from "../../../test/render";
import { HeroFilm } from "./HeroFilm";
import { LanguageDemo } from "./LanguageDemo";
import { HomePage } from "../HomePage";

const sources = (root: ParentNode) =>
  [...root.querySelectorAll("img, source")].map(
    (el) => el.getAttribute("src") ?? el.getAttribute("srcset") ?? "",
  );

describe("the film on the first screen", () => {
  const play = vi.fn(async function (this: HTMLVideoElement) {
    this.dispatchEvent(new Event("play"));
  });
  beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(play);
    vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockReturnValue("");
    // Every picture is already on this phone
    vi.stubGlobal(
      "Image",
      class {
        onload?: () => void;
        set src(_url: string) {
          this.onload?.();
        }
      },
    );
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      this.dispatchEvent(new Event("pause"));
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    play.mockClear();
  });

  it.each([
    ["en", en],
    ["fr", fr],
    ["lt", lt],
  ])("plays in the page's language (%s), silently, and its files exist", (locale, messages) => {
    const { container } = render(
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Vilnius">
        <HeroFilm />
      </NextIntlClientProvider>,
    );
    const film = container.querySelector("video");
    if (!film) throw new Error("no film");
    expect(film.getAttribute("src")).toBe(`/site/film/${locale}.mp4`);
    expect(film.getAttribute("poster")).toBe(`/site/film/${locale}.webp`);
    for (const format of ["", ".av1", ".hevc"]) {
      expect(existsSync(`public/site/film/${locale}${format}.mp4`)).toBe(true);
    }
    expect(existsSync(`public/site/film/${locale}.webp`)).toBe(true);
    expect(film.muted).toBe(true);
    expect(play).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: messages.site.home.film.pause })).toBeTruthy();
  });

  it("loads after its first picture, in the lightest format the browser plays", () => {
    const pictures: { onload?: () => void }[] = [];
    vi.stubGlobal(
      "Image",
      class {
        onload?: () => void;
        constructor() {
          pictures.push(this);
        }
      },
    );
    const plays = (codec: string) =>
      vi
        .spyOn(HTMLMediaElement.prototype, "canPlayType")
        .mockImplementation((type) => (type.includes(codec) ? "probably" : ""));
    const src = (codec: string) => {
      plays(codec);
      const { container, unmount } = renderWithIntl(<HeroFilm />);
      const film = container.querySelector("video");
      expect(film?.getAttribute("src")).toBeNull();
      pictures.at(-1)?.onload?.();
      const chosen = film?.getAttribute("src");
      if (film) fireEvent.error(film);
      expect(film?.getAttribute("src")).toBe("/site/film/en.mp4");
      unmount();
      return chosen;
    };
    expect(src("av01")).toBe("/site/film/en.av1.mp4");
    expect(src("hvc1")).toBe("/site/film/en.hevc.mp4");
    expect(src("none")).toBe("/site/film/en.mp4");
  });

  it("waits for the button with reduced motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    renderWithIntl(<HeroFilm />);
    expect(play).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Play the film" }));
    expect(play).toHaveBeenCalledOnce();
  });
});

describe("the product screens", () => {
  it("are in the visitor's language, and every file exists", () => {
    const { container } = render(
      <NextIntlClientProvider locale="lt" messages={lt} timeZone="Europe/Vilnius">
        <HomePage />
      </NextIntlClientProvider>,
    );
    // The closing photograph has no words, so it is the same in every language
    const shots = sources(container).filter((src) => src !== "/site/closing.webp");
    expect(existsSync("public/site/closing.webp")).toBe(true);
    expect(shots.length).toBeGreaterThan(10);
    for (const src of shots) {
      expect(src).toMatch(/^\/site\/screens\/lt\//);
      expect(existsSync(`public${src}`), src).toBe(true);
    }
  });

  it("the language buttons change the phone, not the page", () => {
    renderWithIntl(<LanguageDemo title="Their phone, their language." />);
    expect(screen.getByRole("img", { name: "Your order is ready!" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Français" }));
    const image = screen.getByRole("img", { name: "Votre commande est prête !" });
    expect(image.getAttribute("src")).toBe("/site/screens/fr/phone-ready.webp");
    expect(screen.getByRole("heading", { name: "Their phone, their language." })).toBeTruthy();
  });
});
