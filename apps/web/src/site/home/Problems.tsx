"use client";

// The problem and the answer, told without words: five things that go wrong at a counter today,
// each drawn pale and broken, then covered by the same scene with ORDORAGO as the page scrolls.
// Drawn in code: sharp at any size, no language in them. Lime is only ever the READY phone.
import { useTranslations } from "next-intl";
import { useRef, type ReactNode } from "react";
import { clamp01, useScrollFrame } from "./useScrollFrame";

const SCENES = [
  { key: "voice", Before: Shouting, After: PhoneRings, wide: true },
  { key: "pagers", Before: PagerMess, After: OneCode, wide: true },
  { key: "money", Before: LostPagers, After: CoinsKept, wide: false },
  { key: "food", Before: ColdFood, After: HotFood, wide: false },
  { key: "range", Before: Tethered, After: FreeToGo, wide: false },
] as const;

export function Problems() {
  const t = useTranslations("site.home.problems");
  return (
    <ul className="m-0 mt-8 grid list-none gap-x-5 gap-y-10 p-0 md:mt-14 md:grid-cols-6 md:gap-y-14">
      {SCENES.map(({ key, Before, After, wide }) => (
        <li key={key} className={wide ? "md:col-span-3" : "md:col-span-2"}>
          <Wipe before={<Before />} after={<After />} />
          <p className="mt-4 mb-0 font-display leading-[1.1] tracking-[-0.02em]">
            <span className="flex items-center gap-2.5 text-[17px] font-medium text-text-secondary md:text-[19px]">
              <Mark path="M6 6l12 12M18 6 6 18" className="size-5 text-coral-text" />
              <span className="sr-only">{t("today")} </span>
              {t(`${key}.before`)}
            </span>
            <span className="mt-1.5 flex items-center gap-2.5 text-[25px] font-bold md:text-[28px]">
              <Mark path="m4 13 5.5 5.5L20 6.5" className="size-5" />
              <span className="sr-only">{t("with")} </span>
              {t(`${key}.after`)}
            </span>
          </p>
        </li>
      ))}
    </ul>
  );
}

function Mark({ path, className }: { path: string; className: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`flex-none ${className}`}
    >
      <path d={path} />
    </svg>
  );
}

/**
 * The second picture slides over the first with the scroll. Without the script, or with reduced
 * motion, it rests halfway, so both are always there to compare.
 */
function Wipe({ before, after }: { before: ReactNode; after: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const cover = useRef<HTMLDivElement>(null);
  const still = useRef<HTMLDivElement>(null);
  useScrollFrame(root, (box, viewport) => {
    if (!cover.current || !still.current) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    // Today until the picture is well in view; ORDORAGO by the time it reaches the middle
    const middle = (box.top + box.height / 2) / viewport;
    const away = (1 - clamp01((0.66 - middle) / 0.24)) * 101;
    const side = document.documentElement.dir === "rtl" ? -1 : 1;
    cover.current.style.transform = `translate3d(${(away * side).toFixed(2)}%, 0, 0)`;
    still.current.style.transform = `translate3d(${(-away * side).toFixed(2)}%, 0, 0)`;
  });
  return (
    <div
      ref={root}
      aria-hidden="true"
      className="relative aspect-[4/3] overflow-hidden rounded-[28px] bg-surface text-text-tertiary lg:rounded-[36px]"
    >
      {before}
      <div
        ref={cover}
        className="site-dark absolute inset-0 [transform:translateX(50%)] overflow-hidden bg-ink text-pearl will-change-transform rtl:[transform:translateX(-50%)]"
      >
        <div
          ref={still}
          className="absolute inset-0 [transform:translateX(-50%)] will-change-transform rtl:[transform:translateX(50%)]"
        >
          {after}
        </div>
      </div>
    </div>
  );
}

// The pieces ---------------------------------------------------------------------------------

function Scene({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 400 300" className="absolute inset-0 size-full" fill="none">
      {children}
    </svg>
  );
}

type At = { x: number; y: number; s?: number | undefined };
const at = ({ x, y, s = 1 }: At) => `translate(${x} ${y}) scale(${s})`;

function Person({
  className = "fill-current",
  sad,
  ...p
}: At & { className?: string; sad?: boolean }) {
  return (
    <g transform={at(p)}>
      <path d="M-29 0v-14a29 27 0 0 1 58 0V0z" className={className} />
      <circle cy="-61" r="18" className={className} />
      {sad && (
        <path
          d="M-7-52q7-8 14 0"
          className="stroke-surface"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
      )}
    </g>
  );
}

function Cook({ shouting, ...p }: At & { shouting?: boolean }) {
  return (
    <g transform={at(p)}>
      <path d="M-34 0v-18a34 30 0 0 1 68 0V0z" className="fill-pearl" />
      <path d="M-15-34h30V0h-30z" className="fill-text-tertiary" />
      <circle cy="-69" r="20" className="fill-pearl" />
      <path
        d="M-17-86v-13a12 12 0 0 1 5-23 14 14 0 0 1 24 0 12 12 0 0 1 5 23v13z"
        className="fill-ink stroke-pearl"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      {shouting && <ellipse cx="-12" cy="-63" rx="6" ry="8" className="fill-coral" />}
    </g>
  );
}

function Pager({ dead, ...p }: At & { dead?: boolean }) {
  return (
    <g transform={at(p)}>
      <circle r="27" className="fill-control-border" />
      <circle r="16" className="fill-surface" />
      {Array.from({ length: 8 }, (_, n) => (
        <circle
          key={n}
          cx={(21.5 * Math.cos((n * Math.PI) / 4)).toFixed(1)}
          cy={(21.5 * Math.sin((n * Math.PI) / 4)).toFixed(1)}
          r="2.6"
          className={dead ? "fill-muted-line" : "fill-coral"}
        />
      ))}
    </g>
  );
}

/** The customer's phone at READY: the only lime on the page's drawings. */
function Phone({ ringing, ...p }: At & { ringing?: boolean }) {
  return (
    <g transform={at(p)} className="site-ready-text">
      {ringing && (
        <path
          d="M-37-20q-10 20 0 40M-50-29q-15 29 0 58M37-20q10 20 0 40M50-29q15 29 0 58"
          stroke="currentColor"
          strokeWidth="5"
          strokeLinecap="round"
        />
      )}
      <rect
        x="-24"
        y="-42"
        width="48"
        height="84"
        rx="11"
        fill="currentColor"
        className="stroke-control-border"
        strokeWidth="4"
      />
      <path
        d="m-10 1 7 8 14-17"
        className="stroke-ink-fixed"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  );
}

function Table({ x, y }: At) {
  return (
    <path
      d={`M${x - 62} ${y}h124M${x} ${y}v44M${x - 22} ${y + 44}h44`}
      className="stroke-control-border"
      strokeWidth="9"
      strokeLinecap="round"
    />
  );
}

function Counter({ from = 0, y = 236 }: { from?: number; y?: number }) {
  return (
    <>
      <path d={`M${from} ${y}h400v80h-400z`} className="fill-muted-line" />
      <path d={`M${from} ${y}h400v12h-400z`} className="fill-control-border" />
    </>
  );
}

function Coin({ x, y, s }: At) {
  return (
    <g transform={at({ x, y, s })}>
      <circle r="22" className="fill-ink stroke-pearl" strokeWidth="5" />
      <path
        d="M9-8a11 11 0 1 0 0 16M-12-3H3M-12 4H2"
        className="stroke-pearl"
        strokeWidth="4"
        strokeLinecap="round"
      />
    </g>
  );
}

function Plate({ x, y }: At) {
  return (
    <g transform={at({ x, y })}>
      <path d="M-46-4a46 34 0 0 1 92 0z" className="fill-pearl" />
      <path
        d="m-24-18 12 8M-4-26l12 10M20-20l8 8"
        className="stroke-text-tertiary"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <path d="M-66 0h132" className="stroke-pearl" strokeWidth="10" strokeLinecap="round" />
    </g>
  );
}

function Flake({ x, y, s }: At) {
  return (
    <path
      transform={at({ x, y, s })}
      d="M0-20v40M-17-10l34 20M17-10l-34 20M-5-17l5 5 5-5M-5 17l5-5 5 5"
      className="stroke-control-border"
      strokeWidth="4.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

// The scenes ---------------------------------------------------------------------------------

const CROWD = [
  [30, 214],
  [84, 206],
  [140, 212],
  [0, 262],
  [56, 256],
  [114, 260],
  [170, 258],
  [28, 312],
  [86, 308],
  [144, 312],
  [200, 310],
] as const;

function Shouting() {
  return (
    <Scene>
      <path
        d="M18 26h196a14 14 0 0 1 14 14v18l38 18-38 14v14a14 14 0 0 1-14 14H18A14 14 0 0 1 4 104V40a14 14 0 0 1 14-14z"
        className="fill-coral"
      />
      <text
        x="116"
        y="101"
        textAnchor="middle"
        className="fill-ink-fixed font-display text-[80px] font-bold"
      >
        34!
      </text>
      <Cook x={316} y={236} s={1.15} shouting />
      <Counter from={236} />
      {CROWD.map(([x, y], n) => (
        <Person
          key={n}
          x={x}
          y={y}
          s={0.9}
          sad
          className={n % 2 ? "fill-text-tertiary" : "fill-control-border"}
        />
      ))}
    </Scene>
  );
}

function PhoneRings() {
  return (
    <Scene>
      <Person x={48} y={214} s={0.95} className="fill-muted-line" />
      <Person x={128} y={214} s={0.95} className="fill-pearl" />
      <Table x={88} y={222} />
      <Phone x={282} y={146} s={1.6} ringing />
    </Scene>
  );
}

function PagerMess() {
  return (
    <Scene>
      <path
        d="M60 232c-40-60 70-40 40-100s90-30 60 40 90 40 60-30 100-40 70 30 60 20 40 60"
        className="stroke-control-border"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <Counter />
      <Pager x={66} y={206} s={1.1} />
      <Pager x={104} y={156} s={1.1} dead />
      <Pager x={150} y={204} s={1.1} dead />
      <Pager x={196} y={150} s={1.1} />
      <Pager x={238} y={204} s={1.1} dead />
      <Pager x={152} y={100} s={1.1} dead />
      {/* The spray bottle: every buzzer is wiped between customers */}
      <g transform="translate(330 236)">
        <path d="M-28 0v-62q0-20 18-26v-18h22v18q18 6 18 26V0z" className="fill-pearl" />
        <path d="M-20-122h42v16h-30l-18 12z" className="fill-pearl" />
        <path
          d="M-40-126l-18-9M-42-114h-20M-40-102l-18 9"
          className="stroke-pearl"
          strokeWidth="5"
          strokeLinecap="round"
        />
      </g>
      {/* A flat battery */}
      <g transform="translate(262 44)">
        <rect
          x="-44"
          y="-20"
          width="84"
          height="40"
          rx="9"
          className="stroke-coral"
          strokeWidth="6"
        />
        <path d="M49-8v16" className="stroke-coral" strokeWidth="7" strokeLinecap="round" />
        <path d="M-32-8v16" className="stroke-coral" strokeWidth="9" strokeLinecap="round" />
      </g>
    </Scene>
  );
}

const QR = ["1110111", "1010101", "1110111", "0001000", "1110101", "1010011", "1110110"];

function OneCode() {
  return (
    <Scene>
      <Counter />
      <g transform="translate(200 236)">
        <path d="M-50 0h100l-8-16h-84z" className="fill-text-tertiary" />
        <rect x="-74" y="-184" width="148" height="172" rx="18" className="fill-pearl" />
        {QR.flatMap((row, r) =>
          [...row].map(
            (cell, c) =>
              cell === "1" && (
                <rect
                  key={`${r}${c}`}
                  x={-52.5 + c * 15}
                  y={-154 + r * 15}
                  width="15.5"
                  height="15.5"
                  className="fill-ink-fixed"
                />
              ),
          ),
        )}
      </g>
    </Scene>
  );
}

function LostPagers() {
  return (
    <Scene>
      {[0, 1, 2, 3, 4, 5].map((n) => {
        const x = 62 + (n % 3) * 72;
        const y = 78 + Math.floor(n / 3) * 76;
        return n === 1 || n === 3 || n === 5 ? (
          <circle
            key={n}
            cx={x}
            cy={y}
            r="27"
            className="stroke-coral"
            strokeWidth="5"
            strokeDasharray="9 9"
            strokeLinecap="round"
          />
        ) : (
          <Pager key={n} x={x} y={y} s={1.1} dead />
        );
      })}
      <Coin x={300} y={70} s={1.1} />
      <Coin x={338} y={134} s={1.1} />
      <Coin x={290} y={184} s={1.1} />
      <path
        d="M318 218v46m-20-20 20 21 20-21"
        className="stroke-coral"
        strokeWidth="9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Scene>
  );
}

function CoinsKept() {
  return (
    <Scene>
      <Counter />
      {[212, 188, 164, 140].map((y) => (
        <rect
          key={y}
          x="78"
          y={y}
          width="92"
          height="22"
          rx="11"
          className="fill-pearl stroke-ink"
          strokeWidth="3"
        />
      ))}
      <Coin x={124} y={106} s={1.35} />
      <Phone x={286} y={150} s={1.65} />
    </Scene>
  );
}

function ColdFood() {
  return (
    <Scene>
      <Flake x={78} y={96} s={1.3} />
      <Flake x={152} y={62} />
      <Flake x={214} y={112} s={0.85} />
      <g transform="translate(316 104)">
        <circle r="46" className="fill-ink stroke-coral" strokeWidth="8" />
        <path
          d="M0-26V0l18 13"
          className="stroke-coral"
          strokeWidth="8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
      <Plate x={142} y={226} />
      <Counter />
    </Scene>
  );
}

function HotFood() {
  return (
    <Scene>
      <path
        d="M96 166q-14-18 0-36t0-36M132 158q-14-18 0-36t0-36M168 166q-14-18 0-36t0-36"
        className="stroke-pearl"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <Plate x={132} y={226} />
      <Person x={318} y={262} s={1.7} className="fill-pearl" />
      <Counter />
      <Phone x={240} y={166} s={0.95} />
    </Scene>
  );
}

function Tethered() {
  return (
    <Scene>
      <circle
        cx="116"
        cy="166"
        r="102"
        className="stroke-control-border"
        strokeWidth="6"
        strokeDasharray="12 14"
        strokeLinecap="round"
      />
      <Pager x={116} y={112} s={1.1} />
      <Person x={72} y={230} s={0.95} sad />
      <Person x={150} y={230} s={0.95} sad className="fill-control-border" />
      <Person x={318} y={240} s={1.2} sad className="fill-control-border" />
      <Pager x={318} y={96} s={1.15} dead />
      <path
        d="m284 62 68 68m0-68-68 68"
        className="stroke-coral"
        strokeWidth="10"
        strokeLinecap="round"
      />
    </Scene>
  );
}

function FreeToGo() {
  return (
    <Scene>
      {/* The restaurant, far away */}
      <path d="M26 236v-52h72v52z" className="fill-muted-line" />
      <path d="M18 184l8-26h72l8 26z" className="fill-control-border" />
      <circle cx="70" cy="70" r="24" className="fill-pearl" />
      <path
        d="M340 236v-62"
        className="stroke-control-border"
        strokeWidth="10"
        strokeLinecap="round"
      />
      <circle cx="340" cy="132" r="48" className="fill-muted-line" />
      <Person x={274} y={236} s={1.3} className="fill-pearl" />
      <path d="M0 238h400" className="stroke-control-border" strokeWidth="8" />
      <Phone x={176} y={150} s={0.95} ringing />
    </Scene>
  );
}
