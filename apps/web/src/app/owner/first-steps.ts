// The three things to do before the first customer (decision 88), and what the server knows of them.
export interface SetupState {
  standPrintedAt: string | null;
  tablets: number;
  testOrderReady: boolean;
  liveAt: string | null;
}

/** In the order they make sense; an owner can take them in any order. */
export const FIRST_STEPS = ["code", "screen", "test"] as const;
export type FirstStep = (typeof FIRST_STEPS)[number];

export const isDone = (state: SetupState): Record<FirstStep, boolean> => ({
  code: state.standPrintedAt !== null,
  screen: state.tablets > 0,
  test: state.testOrderReady,
});
