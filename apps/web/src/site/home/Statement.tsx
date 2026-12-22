"use client";

// The problem in two sentences, whose words come up to full strength as they are read.
// Rendered at full strength: the script dims only what is still ahead of the reader.
import { useRef } from "react";
import { clamp01, useScrollFrame } from "./useScrollFrame";

export function Statement({ text }: { text: string }) {
  const root = useRef<HTMLParagraphElement>(null);
  useScrollFrame(root, (box, viewport) => {
    const el = root.current;
    if (!el || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const words = [...el.children] as HTMLElement[];
    const read = clamp01((viewport * 0.85 - box.top) / (viewport * 0.35 + box.height));
    words.forEach((word, n) => {
      word.style.opacity = String(0.25 + 0.75 * clamp01(read * words.length * 1.15 - n));
    });
  });
  return (
    <p
      ref={root}
      className="m-0 max-w-[22em] font-display text-[27px] leading-[1.25] font-medium tracking-[-0.015em] md:text-[44px] md:leading-[1.18]"
    >
      {text.split(" ").map((word, n) => (
        <span key={n}>{word} </span>
      ))}
    </p>
  );
}
