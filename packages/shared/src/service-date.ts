// Order numbers recycle daily (Blueprint §3): the day is the branch's local calendar date,
// starting at midnight in its time zone.

/** The branch-local date for `now`, as YYYY-MM-DD. Throws on an unknown time zone. */
export function serviceDateFor(timezone: string, now: Date): string {
  // en-CA formats dates as YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
