// A customer's phone while the food is being made, with the restaurant's logo on it.
import type { Drawn } from "@/owner/look";
import { signLines } from "@/owner/look";

const INK = "#14161f";
const PEARL = "#f6f4ee";
const AMBER = "#f2b64d";

export function CustomerPhone({
  name,
  logo,
  look,
}: {
  name: string;
  logo: string | null;
  look: Drawn;
}) {
  const { lines, size } = signLines(name, 150, 20);
  const letter = [...name.trim()][0]?.toUpperCase() ?? "";
  return (
    <svg className="logo-phone" viewBox="0 0 300 330" aria-hidden="true">
      <circle cx="150" cy="180" r="148" fill={look.plate} opacity=".55" />
      <rect x="35" y="10" width="230" height="340" rx="36" fill="#0b0c12" />
      <rect x="44" y="19" width="212" height="340" rx="28" fill={INK} />
      <clipPath id="logo-round">
        <circle cx="82" cy="66" r="26" />
      </clipPath>
      {logo ? (
        <image
          href={logo}
          x="56"
          y="40"
          width="52"
          height="52"
          preserveAspectRatio="xMidYMid slice"
          clipPath="url(#logo-round)"
        />
      ) : (
        <>
          <circle
            cx="82"
            cy="66"
            r="25"
            fill="none"
            stroke={PEARL}
            strokeWidth="2"
            strokeDasharray="5 5"
          />
          <text
            x="82"
            y="74"
            textAnchor="middle"
            fontSize="23"
            fill={PEARL}
            className="font-display font-bold"
          >
            {letter}
          </text>
        </>
      )}
      {lines.map((line, i) => (
        <text
          key={i}
          x="120"
          y={66 + size * 0.35 + (i - (lines.length - 1) / 2) * size * 1.1}
          fontSize={size}
          fill={PEARL}
          className="font-display font-bold"
        >
          {line}
        </text>
      ))}
      <circle cx="150" cy="206" r="78" fill="none" stroke={AMBER} strokeWidth="9" />
      <text
        x="150"
        y="232"
        textAnchor="middle"
        fontSize="74"
        fill={PEARL}
        className="font-display font-bold"
      >
        34
      </text>
    </svg>
  );
}
