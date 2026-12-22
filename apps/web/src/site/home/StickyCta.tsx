"use client";

// A bar along the bottom once the first sheet covers the hero's buttons (the Kyo pattern), and
// (phones and tablets; a wide header keeps its own button), gone again during the live demo, the pinned screens and once the demo request form is on screen. Slides with transform only.
import { useEffect, useState } from "react";
import { useSiteLinks } from "../links";

export function StickyCta({ text, cta }: { text: string; cta: string }) {
  const links = useSiteLinks();
  const [show, setShow] = useState(false);

  useEffect(() => {
    const update = () => {
      const book = document.getElementById("book")?.getBoundingClientRect();
      const pastHero = window.scrollY > window.innerHeight * 0.8;
      const atBook = !!book && book.top < window.innerHeight;
      // Out of the way while a screen is pinned or the demo is played (their words and
      // buttons sit low on a phone)
      const busy = [...document.querySelectorAll("#demo, [data-pinned]")].some((el) => {
        const box = el.getBoundingClientRect();
        return box.top < window.innerHeight * 0.6 && box.bottom > window.innerHeight * 0.4;
      });
      setShow(pastHero && !atBook && !busy);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  return (
    <div
      aria-hidden={!show}
      inert={!show}
      className={`fixed inset-x-0 bottom-0 z-30 bg-ink/85 lg:hidden backdrop-blur transition-transform duration-300 ease-out ${show ? "translate-y-0" : "translate-y-full"}`}
    >
      <div className="mx-auto flex min-h-[72px] w-full max-w-[1180px] items-center gap-5 px-6">
        <p className="m-0 hidden text-[15px] text-text-secondary sm:block">{text}</p>
        <a
          href={links.start}
          className="inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-pearl px-6 font-semibold text-ink sm:ms-auto sm:w-auto"
        >
          {cta}
        </a>
      </div>
    </div>
  );
}
