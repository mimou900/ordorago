// Which order the one printed code on the counter opens (decision 63, every situation is played
// in docs/design/counter-code.html). Pure: the API reads the orders and does what this says.

/** An unconfirmed order can still be offered for this long after staff added it. */
export const SCAN_OFFER_MS = 3 * 60_000;
/** Numbers to choose from, at most. */
export const PICK_MAX = 3;

export interface ScanOrder {
  id: string;
  number: string;
  createdAt: Date;
  /** A phone has it open. */
  scannedAt: Date | null;
  /** Staff went on to the next customer before anybody scanned it. */
  skippedAt: Date | null;
  /** A customer said it is theirs. */
  confirmedAt: Date | null;
}

export type ScanAnswer =
  | { kind: "open"; id: string }
  | { kind: "pick"; numbers: string[] }
  /** Nothing to open yet: the order opens by itself when staff add it. */
  | { kind: "early" }
  /** Their order is there, but not one we may guess: they type its number. */
  | { kind: "type" };

/** The orders this phone may still open, newest first. */
export function offeredOrders<T extends ScanOrder>(
  waiting: readonly T[],
  refused: ReadonlySet<string>,
  now: Date,
): T[] {
  return waiting
    .filter(
      (o) =>
        o.confirmedAt === null &&
        now.getTime() - o.createdAt.getTime() <= SCAN_OFFER_MS &&
        !refused.has(o.id),
    )
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/**
 * `waiting`: today's WAITING orders of the counter. `refused`: orders this phone already said
 * "not my number" to. Never guesses between two orders, and never opens an old one.
 */
export function resolveScan(
  waiting: readonly ScanOrder[],
  refused: ReadonlySet<string>,
  now: Date,
): ScanAnswer {
  const offered = offeredOrders(waiting, refused, now);
  if (refused.size === 0) {
    // The one that waits for its scan; else the only one there is
    const next = offered.filter((o) => !o.scannedAt && !o.skippedAt);
    const [only] = next.length === 1 ? next : offered.length === 1 ? offered : [];
    if (only) return { kind: "open", id: only.id };
  }
  if (offered.length > 0) {
    return { kind: "pick", numbers: offered.slice(0, PICK_MAX).map((o) => o.number) };
  }
  // A skipped order is most likely a customer without a phone, not this one
  const late = waiting.some((o) => !o.confirmedAt && !o.skippedAt);
  return { kind: refused.size > 0 || late ? "type" : "early" };
}
