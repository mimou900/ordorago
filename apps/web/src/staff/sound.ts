// The tablet's only sound: a short click that confirms a READY tap (docs/ux.md §8). Web
// Audio, created by the first tap (browsers allow sound only after one), with a mute that
// this tablet remembers.

const MUTE_KEY = "ordorago:staff-muted";

export function savedMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveMuted(muted: boolean) {
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  } catch {
    // remembered for this visit only
  }
}

type AudioCtor = typeof AudioContext;
let context: AudioContext | null = null;

/** Two quick rising ticks. Call it from inside the tap. */
export function confirmClick() {
  const Ctor =
    (window as unknown as { AudioContext?: AudioCtor }).AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext;
  if (!Ctor) return;
  try {
    context ??= new Ctor();
    void context.resume();
    const start = context.currentTime;
    for (const [offset, frequency] of [
      [0, 880],
      [0.07, 1320],
    ] as const) {
      const osc = context.createOscillator();
      const gain = context.createGain();
      osc.type = "sine";
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start + offset);
      gain.gain.exponentialRampToValueAtTime(0.25, start + offset + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.06);
      osc.connect(gain).connect(context.destination);
      osc.start(start + offset);
      osc.stop(start + offset + 0.07);
    }
  } catch {
    // no sound on this tablet: the card and the words still confirm the tap
  }
}

/**
 * The counter screen's chime for a new ready number: three soft rising notes (a placeholder
 * until the commissioned chime, CLAUDE.md "LATER"). Needs one tap first to unlock audio.
 */
export function counterChime() {
  const Ctor =
    (window as unknown as { AudioContext?: AudioCtor }).AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext;
  if (!Ctor) return;
  try {
    context ??= new Ctor();
    void context.resume();
    const start = context.currentTime;
    for (const [offset, frequency] of [
      [0, 659.25],
      [0.16, 783.99],
      [0.32, 1046.5],
    ] as const) {
      const osc = context.createOscillator();
      const gain = context.createGain();
      osc.type = "sine";
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start + offset);
      gain.gain.exponentialRampToValueAtTime(0.3, start + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.5);
      osc.connect(gain).connect(context.destination);
      osc.start(start + offset);
      osc.stop(start + offset + 0.55);
    }
  } catch {
    // no sound on this screen: the number still pops in
  }
}

/** Unlocks audio inside a tap, so later chimes can play without one. */
export function unlockSound() {
  const Ctor =
    (window as unknown as { AudioContext?: AudioCtor }).AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext;
  if (!Ctor) return;
  try {
    context ??= new Ctor();
    void context.resume();
  } catch {
    // no audio on this device
  }
}
