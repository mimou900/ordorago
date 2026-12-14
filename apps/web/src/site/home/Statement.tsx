"use client";

// One big sentence whose words light up as it scrolls through the screen (the Jaaz pattern).
// Opacity only (CLAUDE.md rule 7); with reduced motion every word is lit from the start.
import { useEffect, useRef, useState } from "react";

export function Statement({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const words = text.split(/\s+/);
  const [lit, setLit] = useState(words.length);

  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const update = () => {
      const box = ref.current?.getBoundingClientRect();
      if (!box) return;
      const progress =
        (window.innerHeight * 0.85 - box.top) / (box.height + window.innerHeight * 0.4);
      setLit(Math.round(Math.min(1, Math.max(0, progress)) * words.length));
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [words.length]);

  return (
    <p
      ref={ref}
      className="m-0 max-w-[980px] font-display text-[30px] leading-[1.15] font-bold tracking-[-0.02em] sm:text-[44px]"
    >
      {words.map((word, i) => (
        <span key={i} className="site-word" data-on={i < lit ? "" : undefined}>
          {word}
          {i < words.length - 1 ? " " : ""}
        </span>
      ))}
    </p>
  );
}
