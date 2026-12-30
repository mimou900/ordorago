// Scan first (decision 91): the customer scans, their phone shows a number, and the counter
// accepts it. The rules, free of the database, so the API and the staff screen agree.

/** A phone whose page was not seen for this long has left the queue. */
export const ARRIVAL_IDLE_MS = 10 * 60_000;
/** However long the page stays open, it is not a customer at the counter any more. */
export const ARRIVAL_MAX_MS = 30 * 60_000;
/** An accept can be taken back this long: 44 was tapped instead of 43. */
export const ACCEPT_UNDO_MS = 15_000;
/** Phones that may wait at one counter at the same moment. */
export const ARRIVALS_MAX = 120;
/**
 * Numbers one address may take at one counter: a full room on one Wi-Fi, but not a stranger at
 * home filling the screen. A quarter of the places, counted for as long as a number can wait, so
 * even two such windows in a row never hold more than half of them.
 * Past it, staff add the customer themselves.
 */
export const ARRIVALS_PER_ADDRESS = ARRIVALS_MAX / 4;
export const ARRIVALS_WINDOW_MS = ARRIVAL_MAX_MS;
/** What a phone gets when receipts have their own numbers: it must not look like one. */
const LETTERS = ["K", "R", "Z"] as const;

/**
 * Numbers for phones where the till prints its own: K1 to K99. The counter types the receipt's
 * number when it accepts, and the phone shows that one from then on.
 */
export const arrivalFormat = (receiptPrefix: string | null) => ({
  kind: "range" as const,
  min: 1,
  max: 99,
  letter: LETTERS.find((l) => !receiptPrefix?.toUpperCase().startsWith(l)) ?? LETTERS[0],
});

/** The one after `last`, skipping those in use; null when all are. */
export function nextArrivalNumber(
  format: ReturnType<typeof arrivalFormat>,
  last: string | null,
  taken: ReadonlySet<string>,
): string | null {
  const from = Number(/^[A-Z](\d{1,2})$/.exec(last ?? "")?.[1] ?? 0);
  for (let i = 0; i < format.max; i += 1) {
    const number = `${format.letter}${((from + i) % format.max) + 1}`;
    if (!taken.has(number)) return number;
  }
  return null;
}
