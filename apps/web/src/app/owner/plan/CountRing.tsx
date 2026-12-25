const R = 84;
const ROUND = 2 * Math.PI * R;

/** Real orders against the plan's limit: a full ring means the limit is reached, never more. */
export function CountRing({
  orders,
  limit,
  label,
}: {
  orders: number;
  limit: number | null;
  label: string;
}) {
  const share = limit ? Math.min(1, orders / limit) : 0;
  return (
    <div className="count-ring">
      <svg viewBox="0 0 200 200" aria-hidden="true">
        <circle cx="100" cy="100" r={R} className="count-all" />
        {share > 0 ? (
          <circle
            cx="100"
            cy="100"
            r={R}
            className="count-used"
            strokeDasharray={`${ROUND * share} ${ROUND}`}
            transform="rotate(-90 100 100)"
          />
        ) : null}
      </svg>
      <p>
        <b>{orders}</b>
        <span>{label}</span>
      </p>
    </div>
  );
}
