// The READY ring as raw samples: a rising fifth (C6 then G6) struck like a small bell,
// repeated every 1.6 s. The first rings grow louder so the sound wakes without startling.

export const SAMPLE_RATE = 22_050;
const PERIOD = 1.6;
const NOTES = [
  { at: 0, hz: 1046.5 },
  { at: 0.2, hz: 1568 },
];
// A bell's partials: the note, its octave and a soft twelfth, each fading at its own pace
const PARTIALS = [
  { ratio: 1, gain: 1, decay: 2.2 },
  { ratio: 2, gain: 0.35, decay: 3.5 },
  { ratio: 3, gain: 0.12, decay: 5 },
];

function bell(t: number, hz: number): number {
  if (t < 0) return 0;
  const attack = Math.min(1, t / 0.004); // no click at the strike
  let sum = 0;
  for (const p of PARTIALS)
    sum += p.gain * Math.exp(-p.decay * t) * Math.sin(2 * Math.PI * hz * p.ratio * t);
  return attack * sum;
}

/** `seconds` of the ring, in [-1, 1]. */
export function ringSamples(seconds: number): Float32Array {
  const samples = new Float32Array(Math.round(seconds * SAMPLE_RATE));
  for (let i = 0; i < samples.length; i += 1) {
    const time = i / SAMPLE_RATE;
    const ring = Math.floor(time / PERIOD);
    const inRing = time - ring * PERIOD;
    const swell = Math.min(1, 0.55 + 0.15 * ring); // full volume from the fourth ring
    let value = 0;
    // The tail of the previous ring carries into this one
    for (const back of [0, PERIOD])
      for (const note of NOTES) value += bell(inRing + back - note.at, note.hz);
    const fadeOut = Math.min(1, (seconds - time) / 0.05);
    samples[i] = Math.max(-1, Math.min(1, 0.42 * swell * fadeOut * value));
  }
  return samples;
}

/** 16-bit mono PCM WAV. */
export function wav(samples: Float32Array): Buffer {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((s, i) => data.writeInt16LE(Math.round(s * 32767), i * 2));
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}
