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

/** The number is on their phone, and the counter taps it. */
export function ScanFirst() {
  return (
    <svg viewBox="0 0 150 120" aria-hidden="true">
      <rect x="22" y="8" width="58" height="104" rx="12" {...paper} />
      <Word x={51} y={72} size={34}>
        43
      </Word>
      <rect x="94" y="38" width="48" height="44" rx="10" {...paper} />
      <Word x={118} y={68} size={22}>
        43
      </Word>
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

/** A pen circles the number, the way you would show it to someone. */
const PEN = "#1F4E8C";

/** A receipt, with its order number when it has one. */
export function Receipt({ number, name }: { number: string | null; name?: string }) {
  const size = number ? Math.min(34, 104 / number.length) : 0;
  return (
    <svg viewBox="0 0 100 140" aria-hidden="true">
      <path
        d="M0 0h100v132l-10 8-10-8-10 8-10-8-10 8-10-8-10 8-10-8-10 8-10-8z"
        fill="#fff"
        stroke="#0002"
      />
      {name ? (
        <Word x={50} y={19} size={Math.min(11, 130 / [...name].length)}>
          {name}
        </Word>
      ) : (
        <rect x="26" y="12" width="48" height="6" rx="3" fill="#CFCBC0" />
      )}
      {number ? (
        <>
          <Word x={50} y={48 + size * 0.36} size={size}>
            {number}
          </Word>
          <path
            d="M18 34C40 24 78 25 88 41 95 58 66 70 40 68 16 66 5 53 15 40 21 33 37 28 58 27"
            fill="none"
            stroke={PEN}
            strokeWidth="3.4"
            strokeLinecap="round"
          />
        </>
      ) : null}
      <g fill="#CFCBC0" transform={number ? "translate(0 80)" : "translate(0 36)"}>
        <path d="M12 0h40v5H12zM70 0h18v5H70zM12 12h32v5H12zM74 12h14v5H74z" />
        {number ? null : <path d="M12 24h46v5H12zM70 24h18v5H70zM12 36h28v5H12zM74 36h14v5H74z" />}
        <path
          d={`M12 ${number ? 27 : 60}h26v8H12zM62 ${number ? 27 : 60}h26v8H62z`}
          fill="#77736A"
        />
      </g>
    </svg>
  );
}

function Then() {
  return (
    <svg className="story-then" viewBox="0 0 20 20" aria-hidden="true">
      <path
        d="M3 10h13M11 4l6 6-6 6"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** One number, three places: the receipt, the customer's phone, the button staff press. */
export function NumberStory({
  receipt,
  number,
  name,
  words,
}: {
  /** As printed; null when receipts have none. */
  receipt: string | null;
  /** As customers and staff see it. */
  number: string;
  name: string;
  words: { receipt: string; phone: string; staff: string; preparing: string; ready: string };
}) {
  const size = Math.min(34, 92 / number.length);
  return (
    <div className="story" dir="ltr">
      <figure>
        <Receipt number={receipt} name={name} />
        <figcaption dir="auto">{words.receipt}</figcaption>
      </figure>
      <Then />
      <figure>
        <svg viewBox="0 0 78 140" aria-hidden="true">
          <rect width="78" height="140" rx="15" fill="#0B0C12" />
          <rect x="5" y="5" width="68" height="130" rx="11" fill={INK} />
          <Word
            x={39}
            y={66 + size * 0.36}
            size={Math.min(size, 60 / (number.length * 0.6))}
            fill={PEARL}
          >
            {number}
          </Word>
          <circle cx="39" cy="92" r="4" fill="#F2B64D" />
          <Word x={39} y={110} size={Math.min(10, 104 / words.preparing.length)} fill="#F2B64D">
            {words.preparing}
          </Word>
        </svg>
        <figcaption dir="auto">{words.phone}</figcaption>
      </figure>
      <Then />
      <figure>
        <svg viewBox="0 0 108 140" aria-hidden="true">
          <path d="M42 122h24l7 18H35z" fill="#0B0C12" />
          <rect y="14" width="108" height="112" rx="14" fill="#0B0C12" />
          <rect x="7" y="21" width="94" height="98" rx="9" fill="#262A3B" />
          <Word x={54} y={52 + size * 0.36} size={size} fill={PEARL}>
            {number}
          </Word>
          <rect x="15" y="80" width="78" height="30" rx="10" fill={PEARL} />
          <Word x={54} y={100} size={Math.min(15, 108 / words.ready.length)}>
            {words.ready}
          </Word>
        </svg>
        <figcaption dir="auto">{words.staff}</figcaption>
      </figure>
    </div>
  );
}
