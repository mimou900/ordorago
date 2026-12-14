// The READY ring's plan (decision 47): two ElevenLabs drafts of a restaurant pager going off
// (a pager rattling on a table, with beeps), taking turns when a ring is longer than one; one per 5 s alert. A stand-in until the commissioned
// chime (CLAUDE.md). ready-sound.ts turns the plan into the files the iPhone plays.

/** iOS plays a notification sound for at most 30 s; anything longer is the default sound. */
export const IOS_LIMIT_S = 30;

/** The pager clips, in scripts/sounds/, each this long. The first is the louder one. */
export const CLIPS = ["pager-1.mp3", "pager-2.mp3"] as const;
export const CLIP_S = 5;

/**
 * The clips to play one after another for a ring of at most `seconds` (and under iOS's
 * limit), taking turns and starting with the first: [0, 1, 0, 1, 0] for 25 s.
 */
export function ringOrder(seconds: number): number[] {
  const count = Math.floor(Math.min(seconds, IOS_LIMIT_S - 1) / CLIP_S);
  return Array.from({ length: count }, (_, i) => i % CLIPS.length);
}
