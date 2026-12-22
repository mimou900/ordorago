"use client";

import { useEffect, useRef, type RefObject } from "react";

/** Calls `update` with the element's box, at most once per frame, while it is on screen. */
export function useScrollFrame<T extends HTMLElement>(
  ref: RefObject<T | null>,
  update: (box: DOMRect, viewport: number) => void,
) {
  const latest = useRef(update);
  useEffect(() => {
    latest.current = update;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    let frame = 0;
    let visible = false;
    const run = () => {
      frame = 0;
      latest.current(el.getBoundingClientRect(), window.innerHeight);
    };
    const onScroll = () => {
      if (visible && !frame) frame = requestAnimationFrame(run);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting;
      // Also when it leaves: a fast scroll must still land on the last state
      if (!frame) frame = requestAnimationFrame(run);
    });
    observer.observe(el);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [ref]);
}

export const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
