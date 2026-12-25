// The owner's own shop, drawn (docs/design/restaurant-area.html): its sign is the restaurant's
// name, its colours and the dish in the window are what they cook (decision 62).
import { signLines, type Drawn } from "./look";

const WINDOW_LIT = "#ffd98a";
const PAPER = "#ffffff";

/** A dish, still unless it is the one that moves now. */
export function Dish({ art, moving }: { art: string; moving?: boolean }) {
  return (
    <svg
      className={`dish ${moving ? "dish-moving" : ""}`}
      viewBox="0 0 190 170"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: art }}
    />
  );
}

function Words(props: { x: number; y: number; size: number; fill: string; children: string }) {
  return (
    <text
      x={props.x}
      y={props.y}
      fontSize={props.size}
      fill={props.fill}
      textAnchor="middle"
      className="font-display font-bold"
    >
      {props.children}
    </text>
  );
}

/** The street behind the shop, in the shop's own colours. */
function Street({ look }: { look: Drawn }) {
  const windows = [
    [24, 236],
    [52, 236],
    [104, 200],
    [132, 200],
    [192, 128],
    [224, 128],
    [192, 160],
    [224, 160],
    [298, 216],
    [330, 216],
    [392, 172],
    [428, 172],
    [392, 204],
    [428, 204],
    [506, 240],
    [540, 240],
  ] as const;
  return (
    <svg
      className="shop-street"
      viewBox="0 0 600 480"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
    >
      <g fill={look.ink} opacity=".1">
        <circle cx="452" cy="104" r="46" />
        <path d="M0 480V214h84v-40h76v306zM160 480V110l58-46 58 46v370zM276 480V196h92v284zM368 480V150h104v330zM472 480V236l64-44 64 44v244z" />
      </g>
      <g fill={look.card} opacity=".75">
        {windows.map(([x, y]) => (
          <rect key={`${x}-${y}`} x={x} y={y} width="15" height="20" rx="3" />
        ))}
      </g>
    </svg>
  );
}

/**
 * Where the dishes stand in the window: x, y, width. The first is the biggest and the only one
 * that moves; up to four others stand beside it, all on the same shelf.
 */
function inWindow(others: number): (readonly [number, number, number])[] {
  if (others === 0) return [[82, 172, 136]];
  if (others === 1)
    return [
      [60, 184, 118],
      [168, 216, 72],
    ];
  const small = [
    [156, 233, 42],
    [198, 233, 42],
    [156, 190, 42],
    [198, 190, 42],
  ] as const;
  return [[60, 196, 100], ...small.slice(0, others)];
}

export function Shop({
  look,
  name,
  openWord,
}: {
  look: Drawn;
  /** On the sign; the sign is a picture, so pages also say the name in words. */
  name: string;
  /** On the door: as drawn while setting up, then only while it is open for orders. */
  openWord?: string;
}) {
  const dark = look.kind === "cafe";
  const wall = dark ? "#fff0f3" : look.plate;
  const sign = dark ? look.plate : look.sign;
  const onSign = dark ? look.sign : look.plate;
  const { lines, size } = signLines(name);
  const first = 72 + size * 0.35 - ((lines.length - 1) * size * 1.08) / 2;
  return (
    <>
      <Street look={look} />
      <svg className="shop" viewBox="0 0 400 300" aria-hidden="true">
        <path d="M0 286h400v14H0z" fill={sign} />
        <path d="M40 40a12 12 0 0 1 12-12h296a12 12 0 0 1 12 12v248H40z" fill={wall} />
        <rect x="54" y="44" width="292" height="56" rx="14" fill={sign} />
        {lines.map((line, i) => (
          <Words key={i} x={200} y={first + i * size * 1.08} size={size} fill={onSign}>
            {line}
          </Words>
        ))}
        <rect
          x="58"
          y="168"
          width="184"
          height="98"
          rx="12"
          fill={dark ? look.plate : WINDOW_LIT}
        />
        {inWindow(look.more.length).map(([x, y, w], i) => {
          const dish = i === 0 ? look : look.more[i - 1];
          return dish ? (
            <svg key={dish.kind} x={x} y={y - (dark ? 2 : 0)} width={w} height={w * 0.691}>
              <Dish art={dish.art} moving={i === 0} />
            </svg>
          ) : null;
        })}
        <rect x="50" y="262" width="200" height="12" rx="6" fill={sign} />
        <path d="M264 288V180a12 12 0 0 1 12-12h58a12 12 0 0 1 12 12v108z" fill={sign} />
        <rect x="276" y="180" width="58" height="62" rx="8" fill={dark ? "#fbd3db" : WINDOW_LIT} />
        {openWord ? (
          <>
            <rect x="279" y="198" width="52" height="24" rx="6" fill={PAPER} />
            <Words x={305} y={215} size={Math.min(14, 78 / openWord.length)} fill="#14161f">
              {openWord}
            </Words>
          </>
        ) : null}
        <circle cx="332" cy="256" r="5" fill={onSign} />
        {look.kind === "other" && look.dish ? (
          <>
            <rect x="58" y="244" width="184" height="32" rx="9" fill={PAPER} />
            <Words x={150} y={266} size={Math.min(19, 290 / [...look.dish].length)} fill="#14161f">
              {look.dish}
            </Words>
          </>
        ) : null}
        {Array.from({ length: 10 }, (_, i) => (
          <path
            key={i}
            d={`M${36 + i * 32.8} 112h32.8v34a16.4 13 0 0 1-32.8 0z`}
            fill={i % 2 ? PAPER : sign}
          />
        ))}
        <path d="M30 106h340v10H30z" fill={sign} />
      </svg>
    </>
  );
}
