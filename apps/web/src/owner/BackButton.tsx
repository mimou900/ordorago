// The way back, where phones and browsers have always had it: a round arrow in the top corner
// that stays there while the page scrolls. The label is read aloud and shown on hover.
export function BackButton({
  label,
  href,
  onClick,
}: { label: string } & (
  { href: string; onClick?: undefined } | { href?: undefined; onClick: () => void }
)) {
  const arrow = (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M15 5l-7 7 7 7" />
    </svg>
  );
  return (
    <div className="shop-back">
      {href === undefined ? (
        <button type="button" aria-label={label} title={label} onClick={onClick}>
          {arrow}
        </button>
      ) : (
        <a href={href} aria-label={label} title={label}>
          {arrow}
        </a>
      )}
    </div>
  );
}
