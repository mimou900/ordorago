// Taps saved on the tablet while it is offline (frame S3, docs/ux.md §3 rule 6: taps never
// get lost). They are kept in local storage, in order, and sent one by one when the
// connection is back. The 3-second READY window starts when the server receives the tap
// (blueprint §6), so a saved tap shows "saved", never a countdown.

export type TapKind = "ready" | "undo" | "collected" | "recall" | "notCollected" | "create";

export interface SavedTap {
  id: string;
  kind: TapKind;
  /** The order it acts on; null for a keypad number nobody had opened yet. */
  orderId: string | null;
  number: string;
  path: string;
  body?: unknown;
  at: number;
}

const STORAGE = "ordorago:staff-taps";

export function loadTaps(): SavedTap[] {
  try {
    const raw = window.localStorage.getItem(STORAGE);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as SavedTap[]).filter(isTap) : [];
  } catch {
    return [];
  }
}

export function saveTaps(taps: readonly SavedTap[]) {
  try {
    if (taps.length === 0) window.localStorage.removeItem(STORAGE);
    else window.localStorage.setItem(STORAGE, JSON.stringify(taps));
  } catch {
    // kept in memory for this visit
  }
}

const KINDS: readonly string[] = ["ready", "undo", "collected", "recall", "notCollected", "create"];
const isTap = (t: unknown): t is SavedTap => {
  const tap = t as Partial<SavedTap> | null;
  return (
    !!tap &&
    typeof tap.id === "string" &&
    typeof tap.path === "string" &&
    // Only our own API paths are ever replayed
    tap.path.startsWith("/v1/") &&
    typeof tap.number === "string" &&
    KINDS.includes(tap.kind as string)
  );
};

/** The last saved tap for an order, which is what its card shows. */
export const savedFor = (taps: readonly SavedTap[], orderId: string) =>
  taps.findLast((t) => t.orderId === orderId) ?? null;

/** A fetch that never reached the API (offline, DNS, dropped connection), not a refusal. */
export const isNetworkError = (e: unknown) => e instanceof TypeError;

/**
 * Sends saved taps in order. Stops at the first network failure and keeps the rest; a tap
 * the API refuses (the order changed meanwhile) is dropped and reported.
 */
export async function sendTaps(
  taps: readonly SavedTap[],
  send: (tap: SavedTap) => Promise<void>,
  onRefused: (tap: SavedTap, error: unknown) => void,
): Promise<SavedTap[]> {
  const left = [...taps];
  while (left.length > 0) {
    const tap = left[0] as SavedTap;
    try {
      await send(tap);
    } catch (e) {
      if (isNetworkError(e)) return left;
      onRefused(tap, e);
    }
    left.shift();
  }
  return left;
}
