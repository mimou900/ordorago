// What the counter screen shows (docs/design/scan-and-big-numbers.html, decisions 64 and 85).
// READY: every number the same size, as big as the space allows, newest first, up to 19. Being
// prepared: up to 18, oldest first. When more wait, the last place says how many aren't shown.

export const READY_SHOWN = 19;
export const PREPARING_SHOWN = 18;

export interface CounterLayout {
  /** Newest first. */
  ready: string[];
  readyMore: number;
  preparing: string[];
  preparingMore: number;
  /** The longest number's length: "A034" needs more width than "034". */
  characters: number;
}

/** The first `max` places; when there are more, the last place is kept for "+N". */
function fill(numbers: readonly string[], max: number): [shown: string[], more: number] {
  if (numbers.length <= max) return [[...numbers], 0];
  return [numbers.slice(0, max - 1), numbers.length - (max - 1)];
}

/** Both lists come from the API oldest first. */
export function counterLayout(
  numbers: readonly string[],
  waiting: readonly string[] = [],
): CounterLayout {
  const [ready, readyMore] = fill([...numbers].reverse(), READY_SHOWN);
  const [preparing, preparingMore] = fill(waiting, PREPARING_SHOWN);
  const characters = Math.max(3, ...[...numbers, ...waiting].map((n) => n.length));
  return { ready, readyMore, preparing, preparingMore, characters };
}

/** The space between two numbers, as a share of the list's width. */
const GAP = 0.018;

export interface NumbersFit {
  columns: number;
  rows: number;
  gap: number;
  size: number;
}

/** The biggest letters with which `count` numbers fill the space: fewer orders, bigger numbers. */
export function fitNumbers(
  width: number,
  height: number,
  count: number,
  characters: number,
  biggest = Infinity,
): NumbersFit | null {
  if (width <= 0 || height <= 0 || count <= 0) return null;
  const gap = width * GAP;
  let best: NumbersFit | null = null;
  for (let columns = 1; columns <= count; columns += 1) {
    const rows = Math.ceil(count / columns);
    const tall = (height - (rows - 1) * gap) / rows;
    const wide = (width - (columns - 1) * gap) / columns;
    // A digit of the headings' font is a little over half as wide as it is tall
    const size = Math.min(tall * 0.78, (wide / characters) * 1.45, biggest);
    if (!best || size > best.size) best = { columns, rows, gap, size };
  }
  return best;
}

/** Numbers that weren't on the screen before: they chime and pop in. */
export const newNumbers = (before: readonly string[], after: readonly string[]) =>
  after.filter((n) => !before.includes(n));
