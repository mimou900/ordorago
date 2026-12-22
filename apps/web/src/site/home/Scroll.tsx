"use client";

// Scroll motion for the home page, transform and opacity only (CLAUDE.md rule 7). With reduced
// motion, or before the script runs, nothing moves.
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
