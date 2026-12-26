// Drawings of the three screens a tablet can become: the team's, the one customers watch, and
// the one that shows a customer their code.
import type { DeviceMode } from "@/staff/device";

const PEARL = "#F6F4EE";
const word = {
  fill: PEARL,
  fontWeight: 700,
  textAnchor: "middle",
  style: { fontFamily: "var(--font-display)" },
} as const;

export function ScreenPicture({ of }: { of: DeviceMode }) {
  return (
    <svg viewBox="0 0 150 108" aria-hidden="true">
      <path
        d={of === "counter" ? "M75 0v14" : "M60 92h30l8 14H52z"}
        stroke="#0B0C12"
        strokeWidth="6"
      />
      <rect x="6" y="8" width="138" height="88" rx="11" fill="#0B0C12" />
      <rect x="11" y="13" width="128" height="78" rx="7" fill="#14161F" />
      {of === "queue" ? (
        <g>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <rect
              key={i}
              x={19 + (i % 3) * 39}
              y={i < 3 ? 21 : 54}
              width="34"
              height="28"
              rx="6"
              fill={i % 4 ? "#33384D" : "#F2B64D"}
            />
          ))}
        </g>
      ) : of === "counter" ? (
        <g {...word}>
          <text x="52" y="66" fontSize="42">
            34
          </text>
          <text x="112" y="44" fontSize="19" opacity="0.65">
            31
          </text>
          <text x="112" y="70" fontSize="19" opacity="0.65">
            28
          </text>
        </g>
      ) : (
        <g>
          <rect x="22" y="23" width="58" height="58" rx="6" fill={PEARL} />
          <path
            d="M29 30h16v16H29zM57 30h16v16H57zM29 58h16v16H29zM52 53h8v8h-8zM64 60h9v14h-9zM52 66h7v8h-7z"
            fill="#14161F"
          />
          <text x="110" y="61" fontSize="27" {...word}>
            34
          </text>
        </g>
      )}
    </svg>
  );
}
