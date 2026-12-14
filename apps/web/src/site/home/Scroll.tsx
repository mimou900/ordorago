"use client";

// Scroll motion for the home page, transform only (CLAUDE.md rule 7). Parallax moves a layer a
// little slower or faster than the page; HorizontalScroll pins a row of panels and slides it
// sideways while the visitor scrolls down. With reduced motion, or before the script runs,
// nothing moves: the layer stays put and the panels are a normal sideways-swipe row.
import { useEffect, useRef, useState, type ReactNode } from "react";

const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** Moves its children by `speed` times the distance from the viewport's centre. */
export function Parallax({
  speed,
  children,
  className = "",
}: {
  speed: number;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || reduced() || typeof IntersectionObserver === "undefined") return;
    let frame = 0;
    let visible = false;
    const update = () => {
      frame = 0;
      const box = el.parentElement?.getBoundingClientRect();
      if (!box) return;
      const offset = box.top + box.height / 2 - window.innerHeight / 2;
      el.style.transform = `translate3d(0, ${(-offset * speed).toFixed(1)}px, 0)`;
    };
    const onScroll = () => {
      if (visible && !frame) frame = requestAnimationFrame(update);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting;
      onScroll();
    });
    if (el.parentElement) observer.observe(el.parentElement);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [speed]);

  return (
    <div ref={ref} className={`will-change-transform ${className}`}>
      {children}
    </div>
  );
}

/** A row of panels that slides sideways as the page scrolls down (pinned while it does). */
export function HorizontalScroll({ children, label }: { children: ReactNode; label: string }) {
  const outer = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState(false);
  const [distance, setDistance] = useState(0);

  useEffect(() => {
    if (reduced()) return;
    const measure = () => {
      const t = track.current;
      if (!t) return;
      setDistance(Math.max(0, t.scrollWidth - window.innerWidth));
    };
    setPinned(true);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  useEffect(() => {
    if (!pinned) return;
    let frame = 0;
    const rtl = document.documentElement.dir === "rtl";
    const update = () => {
      frame = 0;
      const o = outer.current;
      const t = track.current;
      if (!o || !t) return;
      const box = o.getBoundingClientRect();
      const span = box.height - window.innerHeight;
      const progress = span > 0 ? Math.min(1, Math.max(0, -box.top / span)) : 0;
      const x = progress * distance * (rtl ? 1 : -1);
      t.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [pinned, distance]);

  if (!pinned) {
    return (
      <div
        role="group"
        aria-label={label}
        tabIndex={0}
        className="flex snap-x snap-mandatory gap-6 overflow-x-auto px-6 pb-6 [scrollbar-width:none]"
      >
        {children}
      </div>
    );
  }
  return (
    <div ref={outer} style={{ height: `calc(100vh + ${distance}px)` }} className="relative">
      <div className="sticky top-0 flex h-dvh items-center overflow-hidden">
        <div ref={track} className="flex gap-6 px-6 will-change-transform sm:gap-10 sm:px-[8vw]">
          {children}
        </div>
      </div>
    </div>
  );
}

/**
 * Two lines of giant words that slide in opposite directions as the page scrolls (works on
 * phones too, where there is no pointer to play with). Decorative: the same promises are
 * written out in the page, so screen readers skip it.
 */
export function ScrollMarquee({ items }: { items: string[] }) {
  const root = useRef<HTMLDivElement>(null);
  const rows = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const el = root.current;
    if (!el || reduced() || typeof IntersectionObserver === "undefined") return;
    let frame = 0;
    let visible = false;
    const rtl = document.documentElement.dir === "rtl" ? -1 : 1;
    const update = () => {
      frame = 0;
      const box = el.getBoundingClientRect();
      // -1 as it enters at the bottom, +1 as it leaves at the top
      const p = 1 - ((box.top + box.height) / (window.innerHeight + box.height)) * 2;
      rows.current.forEach((row, n) => {
        if (!row) return;
        const x = p * window.innerWidth * 0.35 * (n % 2 ? 1 : -1) * rtl;
        row.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
      });
    };
    const onScroll = () => {
      if (visible && !frame) frame = requestAnimationFrame(update);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting;
      onScroll();
    });
    observer.observe(el);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);

  const line = (list: string[]) =>
    [...list, ...list, ...list].map((text, n) => (
      <span key={n} className="flex flex-none items-center gap-[0.35em]">
        {text}
        <span className="inline-block size-[0.18em] rounded-full bg-text-tertiary" />
      </span>
    ));

  return (
    <div
      ref={root}
      aria-hidden="true"
      className="mx-[calc(50%-50vw)] flex w-screen flex-col gap-2 overflow-hidden py-6 font-display text-[clamp(44px,9vw,120px)] leading-[1.05] font-bold tracking-[-0.04em] whitespace-nowrap select-none"
    >
      {[items, [...items].reverse()].map((list, n) => (
        <div
          key={n}
          ref={(node) => {
            rows.current[n] = node;
          }}
          className={`flex gap-[0.35em] will-change-transform ${n ? "-ms-[60vw] text-text-tertiary" : "-ms-[30vw]"}`}
        >
          {line(list)}
        </div>
      ))}
    </div>
  );
}

/**
 * Rises into place the first time it scrolls into view (once; transform and opacity only).
 * Rendered visible, so the page reads fine before the script runs or with reduced motion;
 * only things still below the screen when the page loads are hidden and then revealed.
 */
export function Reveal({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"static" | "waiting" | "shown">("static");

  useEffect(() => {
    const el = ref.current;
    if (!el || reduced() || typeof IntersectionObserver === "undefined") return;
    if (el.getBoundingClientRect().top < window.innerHeight) return;
    setState("waiting");
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        setState("shown");
        observer.disconnect();
      },
      { rootMargin: "0px 0px -12% 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`${state === "static" ? "" : "transition-[opacity,transform] duration-700 ease-[cubic-bezier(0.23,1,0.32,1)]"} ${state === "waiting" ? "translate-y-10 opacity-0" : ""} ${className}`}
    >
      {children}
    </div>
  );
}
