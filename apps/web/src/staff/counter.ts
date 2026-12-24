// What the counter screen shows (docs/design/counter-and-team.html, decision 64). READY: the
// newest number is the biggest, the others stay on smaller tiles, up to 19 in all. Being
// prepared: up to 18, oldest first. When more wait, the last place says how many aren't shown.

export const READY_SHOWN = 19;
export const PREPARING_SHOWN = 18;

export interface CounterLayout {
  /** The number that became ready last, on the big tile. */
  newest: string | undefined;
  /** The other ready numbers, newest first. */
  others: string[];
  othersMore: number;
  preparing: string[];
  preparingMore: number;
  /** How far numbers shrink to fit: 1 up to three characters, less for longer ones ("A034"). */
  fit: number;
}

/** The first `max` places; when there are more, the last place is kept for "+N". */
function fill(numbers: readonly string[], max: number): [shown: string[], more: number] {
  if (numbers.length <= max) return [[...numbers], 0];
  return [numbers.slice(0, max - 1), numbers.length - (max - 1)];
}

/** Both lists come from the API oldest first. */
export function counterLayout(
  ready: readonly string[],
  waiting: readonly string[] = [],
): CounterLayout {
  const [newest, ...rest] = [...ready].reverse();
  const [others, othersMore] = fill(rest, READY_SHOWN - 1);
  const [preparing, preparingMore] = fill(waiting, PREPARING_SHOWN);
  const longest = Math.max(3, ...[...ready, ...waiting].map((n) => n.length));
  return { newest, others, othersMore, preparing, preparingMore, fit: 3 / longest };
}

/** Numbers that weren't on the screen before: they chime, and the newest pops in. */
export const newNumbers = (before: readonly string[], after: readonly string[]) =>
  after.filter((n) => !before.includes(n));
