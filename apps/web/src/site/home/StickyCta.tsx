"use client";

// A bar along the bottom once the hero's buttons have scrolled away (the Kyo pattern), and
// gone again during the live demo and once the demo request form is on screen. Slides with transform only.
import { useEffect, useState } from "react";
import { START_HREF } from "../links";

export function StickyCta({ text, cta }: { text: string; cta: string }) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const update = () => {
      const hero = document.getElementById("hero-cta")?.getBoundingClientRect();
      const book = document.getElementById("book")?.getBoundingClientRect();
      const pastHero = !!hero && hero.bottom < 0;
      const atBook = !!book && book.top < window.innerHeight;
      // Out of the way while the visitor plays the demo (its buttons sit low on a phone)
      const demo = document.getElementById("demo")?.getBoundingClientRect();
      const inDemo =
        !!demo && demo.top < window.innerHeight * 0.6 && demo.bottom > window.innerHeight * 0.4;
      setShow(pastHero && !atBook && !inDemo);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  return (
    <div
      aria-hidden={!show}
      inert={!show}
      className={`fixed inset-x-0 bottom-0 z-30 bg-ink/85 backdrop-blur transition-transform duration-300 ease-out ${show ? "translate-y-0" : "translate-y-full"}`}
    >
      <div className="mx-auto flex min-h-[72px] w-full max-w-[1180px] items-center gap-5 px-6">
        <p className="m-0 hidden text-[15px] text-text-secondary sm:block">{text}</p>
        <a
          href={START_HREF}
          className="inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-pearl px-6 font-semibold text-ink sm:ms-auto sm:w-auto"
        >
          {cta}
        </a>
      </div>
    </div>
  );
}
