import { gaussian, mulberry32 } from '../core/random';

/**
 * A synthetic concert-hall impulse response for a ConvolverNode: a short
 * pre-delay, a handful of early reflections, then a decaying noise tail that
 * darkens as it fades (air and walls soak up high frequencies first).
 * Left and right use different noise, which gives the stereo width.
 */
export function impulseResponse(
  sampleRate: number,
  seconds = 2.6,
  seed = 11,
): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const length = Math.round(seconds * sampleRate);
  const rt60 = seconds * 0.85;
  const preDelay = Math.round(0.014 * sampleRate);
  const channels: [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] = [
    new Float32Array(length),
    new Float32Array(length),
  ];
  channels.forEach((ch, c) => {
    const rand = mulberry32(seed + c * 101);
    let lp = 0;
    for (let i = preDelay; i < length; i++) {
      const t = (i - preDelay) / sampleRate;
      const env = Math.pow(10, (-3 * t) / rt60); // −60 dB at rt60
      const cutoff = 0.92 * Math.exp(-t * 1.6) + 0.05;
      lp += cutoff * (gaussian(rand) - lp);
      ch[i] = lp * env;
    }
    // Early reflections: sparse, louder taps in the first 70 ms.
    for (let k = 0; k < 9; k++) {
      const at = preDelay + Math.round((0.004 + rand() * 0.066) * sampleRate);
      if (at < length) ch[at]! += (rand() < 0.5 ? -1 : 1) * (0.9 - k * 0.07);
    }
    // Normalise each channel to unit energy so the wet level is predictable.
    let energy = 0;
    for (let i = 0; i < length; i++) energy += ch[i]! * ch[i]!;
    const g = energy > 0 ? 1 / Math.sqrt(energy) : 1;
    for (let i = 0; i < length; i++) ch[i]! *= g;
  });
  return channels;
}
