// How big the numbers on the staff screen are (docs/design/staff-rush.html, decision 85): as big
// as the space allows, in a few steps, so one order more or less doesn't resize the others.

export const WAITING_STEPS = [9, 20, 42, 80] as const;
export const READY_STEPS = [8, 12, 20] as const;
/** Phones at the counter: a few at a time. */
export const ARRIVAL_STEPS = [6, 12, 20, 40] as const;

/** Between two numbers, in px (staff.css). */
const GAP = 10;
/** A staff touch target is never lower (CLAUDE.md rule 6). */
const LOWEST = 64;
const TALLEST = 150;

export interface TileFit {
  columns: number;
  row: number;
  number: number;
  /** The words under the number. */
  words: number;
}

/** The step this many orders fall in: sizes only change between steps. */
export const stepFor = (count: number, steps: readonly number[]) =>
  steps.find((s) => s >= count) ?? count;

/** The columns that give `places` numbers the most room. Past the lowest height the list scrolls. */
export function fitTiles(
  width: number,
  height: number,
  places: number,
  narrowest: number,
  /** The longest number shown: "A034" needs more width than "034". */
  characters = 3,
): TileFit | null {
  if (width <= 0 || height <= 0) return null;
  let best: (TileFit & { score: number }) | null = null;
  // One wide column reads best while only a few people stand there
  for (let columns = places <= 1 ? 1 : 2; columns <= 14; columns += 1) {
    const tile = (width - (columns - 1) * GAP) / columns;
    if (tile < narrowest && best) break;
    const rows = Math.ceil(places / columns);
    const room = Math.min((height - (rows - 1) * GAP) / rows, TALLEST);
    const score = room < LOWEST ? room / 4 : Math.min(tile * 0.62, room);
    if (best && score <= best.score) continue;
    const row = Math.max(LOWEST, Math.floor(room));
    best = {
      score,
      columns,
      row,
      number: Math.floor(Math.min(row * 0.54, (tile * 1.08) / Math.max(3, characters))),
      words: tile < 105 || row < 76 ? 15 : 17,
    };
  }
  if (!best) return null;
  const { score: _score, ...fit } = best;
  return fit;
}
