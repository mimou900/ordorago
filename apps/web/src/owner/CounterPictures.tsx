// Drawings for setting up the counter (docs/design/restaurant-area.html): the printed code, two
// of them, a numbered ticket, and receipts. The QR codes here are pictures, not real ones.
const INK = "#14161F";
const PEARL = "#F6F4EE";
const CELLS = 21;

/** The dark squares of a made-up code, in a square of CELLS + 2 units. Always the same. */
const FAKE = (() => {
  let seed = 7;
  let d = "";
  const inCorner = (i: number, j: number) => (i < 8 && (j < 8 || j >= 13)) || (i >= 13 && j < 8);
  for (let i = 0; i < CELLS; i += 1) {
    for (let j = 0; j < CELLS; j += 1) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      if (!inCorner(i, j) && seed / 2147483648 > 0.52) d += `M${i + 1} ${j + 1}h1v1h-1z`;
    }
  }
  for (const [x, y] of [
    [1, 1],
    [15, 1],
    [1, 15],
  ] as const) {
    d += `M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}v5h5v-5zM${x + 2} ${y + 2}h3v3h-3z`;
  }
  return d;
})();

function Code({ x, y, size }: { x: number; y: number; size: number }) {
  return (
    <path d={FAKE} fill={INK} transform={`translate(${x} ${y}) scale(${size / (CELLS + 2)})`} />
  );
}

function Word(props: { x: number; y: number; size: number; fill?: string; children: string }) {
  return (
    <text
      x={props.x}
      y={props.y}
      fontSize={props.size}
      fontWeight="700"
      fill={props.fill ?? INK}
      textAnchor="middle"
      style={{ fontFamily: "var(--font-display)" }}
    >
      {props.children}
    </text>
  );
}

function Phone({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <rect x={x} y={y} width="44" height="82" rx="9" fill="#0B0C12" />
      <rect x={x + 3} y={y + 3} width="38" height="76" rx="7" fill={INK} />
      <Word x={x + 22} y={y + 40} size={17} fill={PEARL}>
        34
      </Word>
      <circle cx={x + 22} cy={y + 56} r="4" fill="#F2B64D" />
    </g>
  );
}

const paper = { fill: "#fff", stroke: "#0002" };

export function OneCode({ scanMe }: { scanMe: string }) {
  return (
    <svg viewBox="0 0 150 120" aria-hidden="true">
      <path d="M16 8h66l8 104H8z" {...paper} />
      <Code x={20} y={22} size={58} />
      <Word x={49} y={100} size={Math.min(13, 110 / scanMe.length)}>
        {scanMe}
      </Word>
      <Phone x={102} y={34} />
    </svg>
  );
}

export function TwoCodes() {
  return (
    <svg viewBox="0 0 150 120" aria-hidden="true">
      <path d="M8 40h50l6 72H2z" {...paper} />
      <Code x={14} y={50} size={40} />
      <rect x="78" y="6" width="58" height="66" rx="8" {...paper} />
      <Code x={86} y={16} size={42} />
      <Phone x={102} y={62} />
    </svg>
  );
}

export function Ticket() {
  return (
    <svg viewBox="0 0 150 120" aria-hidden="true">
      <path d="M10 6h72v108l-9-7-9 7-9-7-9 7-9-7-9 7-9-7-9 7z" {...paper} />
      <Word x={46} y={38} size={30}>
        34
      </Word>
      <Code x={21} y={46} size={50} />
      <Phone x={102} y={34} />
    </svg>
  );
}

/** A receipt with its order number, or with only the price when it has none. */
export function Receipt({ number }: { number: string | null }) {
  return (
    <svg viewBox="0 0 100 150" aria-hidden="true">
      <path d="M0 0h100v142l-10 8-10-8-10 8-10-8-10 8-10-8-10 8-10-8-10 8-10-8z" fill="#fff" />
      <g fill="#CFCBC0">
        <rect x="16" y="16" width="44" height="6" rx="3" />
        <rect x="16" y="30" width="68" height="5" rx="2" />
        <rect x="16" y="106" width="68" height="5" rx="2" />
        <rect x="16" y="118" width="50" height="5" rx="2" />
      </g>
      {number ? (
        <Word x={50} y={84} size={Math.min(40, 132 / number.length)}>
          {number}
        </Word>
      ) : (
        <Word x={50} y={80} size={22}>
          €8.50
        </Word>
      )}
    </svg>
  );
}
