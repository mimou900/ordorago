"use client";

// The first thing a visitor sees: an 18-second silent film for restaurant owners, in the page's language.
// Its words are on screen, so it needs no sound. Made from `film/` (see film/render.sh).
// It loops and can always be paused (WCAG 2.2.2); with reduced motion it waits for the button.
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { preload } from "react-dom";
import { shotLocale } from "./screens";

/** Browsers may refuse (battery saver), and very old ones return nothing: the poster stays. */
const start = (el: HTMLVideoElement) => {
  Promise.resolve(el.play()).catch(() => undefined);
};

/** Lightest first (about 1, 1.6 and 3.2 MB, equally sharp); every browser plays the last one. */
const FORMATS = [
  ['video/mp4; codecs="av01.0.08M.10"', ".av1.mp4"],
  ['video/mp4; codecs="hvc1.1.6.L120.90"', ".hevc.mp4"],
] as const;

export const filmUrl = (el: HTMLVideoElement, locale: string) =>
  `/site/film/${locale}${FORMATS.find(([type]) => el.canPlayType(type) === "probably")?.[1] ?? ".mp4"}`;

export function HeroFilm({ className = "" }: { className?: string }) {
  const t = useTranslations("site.home.film");
  const locale = shotLocale(useLocale());
  const poster = `/site/film/${locale}.webp`;
  // The first thing to see, so it goes ahead of the scripts and of the film itself
  preload(poster, { as: "image", fetchPriority: "high" });
  const video = useRef<HTMLVideoElement>(null);
  /** What the visitor wants; the film also rests by itself once the page has scrolled past it. */
  const wanted = useRef(true);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    wanted.current = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const sync = () => {
      // The sheets slide over the first screen, so it counts as "in view" long after it is hidden
      const covered = window.scrollY > window.innerHeight * 0.9;
      if (!wanted.current || covered) el.pause();
      else if (el.paused) start(el);
    };
    // On a slow connection the film would hold up the first picture: it loads right after it
    const picture = new Image();
    const load = () => {
      el.src = filmUrl(el, locale);
      sync();
    };
    picture.onload = load;
    picture.onerror = load;
    picture.src = `/site/film/${locale}.webp`;
    window.addEventListener("scroll", sync, { passive: true });
    return () => {
      picture.onload = null;
      picture.onerror = null;
      window.removeEventListener("scroll", sync);
    };
  }, [locale]);

  const toggle = () => {
    const el = video.current;
    if (!el) return;
    wanted.current = el.paused;
    if (el.paused) start(el);
    else el.pause();
  };

  return (
    <div
      className={`relative aspect-[4/5] lg:overflow-hidden lg:rounded-[36px] lg:bg-surface lg:shadow-[0_0_0_1.5px_#3a3e50,0_50px_70px_-30px_rgb(0_0_0/0.55)] ${className}`}
    >
      {/* Remounted per language, so the poster and the film change together */}
      <video
        key={locale}
        ref={video}
        aria-label={t("label")}
        poster={poster}
        width={1080}
        height={1350}
        muted
        loop
        playsInline
        preload="metadata"
        disablePictureInPicture
        // A phone that promised a format and cannot play it still gets the one that always works
        onError={({ currentTarget: el }) => {
          const always = `/site/film/${locale}.mp4`;
          if (!el.getAttribute("src") || el.getAttribute("src") === always) return;
          el.src = always;
          if (wanted.current) start(el);
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        className="site-film size-full object-cover sm:max-lg:rounded-t-[28px]"
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? t("pause") : t("play")}
        className="absolute end-3 bottom-3 grid size-11 cursor-pointer place-items-center rounded-full border-0 bg-[#14161f]/75 text-[#f6f4ee] transition-transform duration-150 ease-out active:scale-[0.94]"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          {playing ? (
            <path d="M6 4h4v16H6zM14 4h4v16h-4z" />
          ) : (
            <path d="M7 4.2v15.6a1 1 0 0 0 1.5.9l12.6-7.8a1 1 0 0 0 0-1.8L8.5 3.3A1 1 0 0 0 7 4.2z" />
          )}
        </svg>
      </button>
    </div>
  );
}
