// The counter screen's grid (frames C1 to C3): every number on its own tile, so neighbours
// never read as one long number. Up to 8 numbers: 4 big columns. Up to 18: 6 smaller ones.
// Beyond that, the 18 oldest stay and "+N more" says how many are not shown; a row is never
// cut off half-way.

export const MAX_SHOWN = 18;

export interface CounterLayout {
  shown: string[];
  more: number;
  busy: boolean;
}

export function counterLayout(numbers: readonly string[]): CounterLayout {
  const shown = numbers.slice(0, MAX_SHOWN);
  return { shown, more: numbers.length - shown.length, busy: numbers.length > 8 };
}

/** Numbers that weren't on the screen before: they pop in and chime. */
export const newNumbers = (before: readonly string[], after: readonly string[]) =>
  after.filter((n) => !before.includes(n));
