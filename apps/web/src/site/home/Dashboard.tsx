"use client";

// The staff side: the real tablet stays in view while the page scrolls through what it does.
// On a phone the tablet sticks under the header and the words pass below it.
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { shotLocale, TabletShot, type StaffScreen } from "./screens";
import { useScrollFrame } from "./useScrollFrame";

const BLOCKS = [
  { screen: "queue", text: "staff.ready" },
  { screen: "undo", text: "staff.undo" },
  { screen: "coming", text: "surfaces.coming" },
  { screen: "counter", text: "surfaces.counter" },
] as const satisfies readonly { screen: StaffScreen; text: string }[];
const SCREENS = BLOCKS.map((b) => b.screen);

export function Dashboard() {
  const t = useTranslations("site.home");
  const locale = shotLocale(useLocale());
  const root = useRef<HTMLDivElement>(null);
  const blocks = useRef<(HTMLLIElement | null)[]>([]);
  const [active, setActive] = useState(0);

  useScrollFrame(root, (_box, viewport) => {
    // The block whose words are nearest the reading line: below the tablet on a phone
    const line = viewport * (window.innerWidth < 768 ? 0.74 : 0.5);
    let best = 0;
    let distance = Infinity;
    blocks.current.forEach((block, n) => {
      const box = block?.getBoundingClientRect();
      if (!box) return;
      const d = Math.abs(box.top + box.height / 2 - line);
      if (d < distance) [best, distance] = [n, d];
    });
    setActive(best);
  });

  return (
    <div
      ref={root}
      data-pinned
      className="relative mt-8 md:-mt-[6svh] md:grid md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] md:gap-8 lg:grid-cols-[minmax(0,0.5fr)_minmax(0,1.5fr)] lg:gap-12"
    >
      <div className="sticky top-[64px] z-10 -mx-5 bg-ink px-5 pt-3 pb-6 md:top-0 md:order-2 md:mx-0 md:flex md:h-svh md:items-center md:bg-transparent md:p-0 md:pt-[64px]">
        <TabletShot locale={locale} screens={SCREENS} active={BLOCKS[active]?.screen ?? "queue"} />
      </div>
      <ul className="m-0 list-none p-0">
        {BLOCKS.map((block, n) => (
          <li
            key={block.screen}
            ref={(node) => {
              blocks.current[n] = node;
            }}
            className="flex min-h-[46svh] flex-col justify-center md:min-h-[72svh] md:first:mt-[14svh] md:last:mb-[14svh]"
          >
            <h3 className="m-0 font-display text-[29px] leading-[1.08] font-bold tracking-[-0.02em] md:text-[32px] lg:text-[38px]">
              {t(`${block.text}.title`)}
            </h3>
            <p className="mt-2 mb-0 text-[17px] text-text-secondary md:mt-4 md:text-[19px]">
              {t(`${block.text}.body`)}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
