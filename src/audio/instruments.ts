import type { InstrumentName } from '../core/instrumentInfo';
import { midiToFrequency } from '../core/music';
import { mulberry32 } from '../core/random';

/**
 * Sample-free instruments. Every note is synthesised once, from a small
 * physical model, into a mono buffer; playback then only adds the touch
 * (loudness, brightness and the damper). No recordings are shipped.
 *
 * All functions here are pure and deterministic, which keeps them testable
 * and lets an offline render of a take sound exactly like the live one.
 */

/** Seconds a note's buffer lasts before it has decayed to silence. */
export function noteDuration(instrument: InstrumentName, midi: number): number {
  const f = midiToFrequency(midi);
  switch (instrument) {
    case 'grand':
      return Math.min(8, Math.max(1.4, 2.4 * grandDecay(f)));
    case 'electric':
      return Math.min(6, Math.max(1.2, 3 * Math.pow(261.6 / f, 0.4)));
    case 'glass':
      return Math.min(5, Math.max(1.2, 3.2 * Math.pow(523 / f, 0.3)));
  }
}

/** The prompt decay time of a piano string, seconds: long in the bass, short in the treble. */
const grandDecay = (f: number): number => Math.min(9, Math.max(0.5, 3.2 * Math.pow(261.6 / f, 0.55)));

/**
 * String inharmonicity B (Fletcher): stiff strings stretch their overtones,
 * partial n sounds at n·f0·√(1 + B·n²). B grows towards the treble.
 */
export const inharmonicity = (midi: number): number => 2e-5 * Math.exp(0.045 * (midi - 21));

export const partialFrequency = (f0: number, n: number, b: number): number => n * f0 * Math.sqrt(1 + b * n * n);

/**
 * Adds a damped sinusoid to `out` with a recursive oscillator
 * (y[n] = 2cos(ω)·y[n−1] − y[n−2]), which costs one multiply-add per sample
 * instead of a Math.sin call. The envelope is a sum of two exponentials:
 * the quick "prompt sound" and the long "aftersound" of a real piano.
 */
function addPartial(
  out: Float32Array,
  sampleRate: number,
  freq: number,
  amp: number,
  tauFast: number,
  tauSlow: number,
  slowShare: number,
  phase: number,
): void {
  const w = (2 * Math.PI * freq) / sampleRate;
  const k = 2 * Math.cos(w);
  let y1 = Math.sin(phase - w);
  let y2 = Math.sin(phase - 2 * w);
  const d1 = Math.exp(-1 / (tauFast * sampleRate));
  const d2 = Math.exp(-1 / (tauSlow * sampleRate));
  let e1 = amp * (1 - slowShare);
  let e2 = amp * slowShare;
  // Stop once the partial is inaudible (−80 dB below its start).
  const floor = amp * 1e-4;
  const n = out.length;
  for (let i = 0; i < n; i++) {
    const y = k * y1 - y2;
    y2 = y1;
    y1 = y;
    out[i]! += y * (e1 + e2);
    e1 *= d1;
    e2 *= d2;
    if ((i & 1023) === 0 && e1 + e2 < floor) break;
  }
}

function renderGrand(midi: number, sampleRate: number, out: Float32Array): void {
  const f0 = midiToFrequency(midi);
  const b = inharmonicity(midi);
  const base = grandDecay(f0);
  const rand = mulberry32(midi * 7919 + 1);
  const nyquist = Math.min(sampleRate * 0.45, 14000);
  // Two strings per note (one in the deep bass), a fraction of a cent apart: the slow
  // beating between them is what makes a piano sound "alive".
  const detunes = midi < 40 ? [0] : [-0.8, 0.8];
  const strikePoint = 1 / 7.6; // the hammer hits about 1/8 of the way along the string
  for (let n = 1; n <= 36; n++) {
    const fn = partialFrequency(f0, n, b);
    if (fn >= nyquist) break;
    // Hammer position notches some overtones; higher overtones are weaker.
    const amp = (Math.abs(Math.sin(n * Math.PI * strikePoint)) + 0.08) / Math.pow(n, 1.05);
    const tauFast = base / (1 + fn / 1900);
    const tauSlow = tauFast * 3.6;
    for (const cents of detunes) {
      const f = fn * Math.pow(2, (cents * (1 + rand() * 0.3)) / 1200);
      addPartial(out, sampleRate, f, amp / detunes.length, tauFast, tauSlow, 0.28, rand() * Math.PI * 2);
    }
  }
  // The thump of the hammer: a few milliseconds of filtered noise.
  let lp = 0;
  let prevLp = 0;
  let hp = 0;
  const thumpTau = 0.004 + 0.004 * (60 / Math.max(midi, 24));
  const len = Math.min(out.length, Math.round(sampleRate * 0.06));
  const cut = Math.min(0.9, (2 * Math.PI * Math.min(6000, f0 * 8)) / sampleRate);
  for (let i = 0; i < len; i++) {
    const noise = rand() * 2 - 1;
    lp += cut * (noise - lp);
    hp = lp - prevLp + 0.995 * hp; // DC blocker: keeps the thump from pushing the speaker
    prevLp = lp;
    out[i]! += 0.35 * hp * Math.exp(-i / (thumpTau * sampleRate));
  }
}

function renderElectric(midi: number, sampleRate: number, out: Float32Array): void {
  // Two-operator FM, the classic "tine" electric piano: a sine whose phase is
  // pushed by another sine at the same frequency, with the push fading out.
  const f0 = midiToFrequency(midi);
  const tau = 1.8 * Math.pow(261.6 / f0, 0.4);
  const w = (2 * Math.PI * f0) / sampleRate;
  const tine = 14 * f0 < sampleRate * 0.45;
  const wt = w * 14;
  for (let i = 0; i < out.length; i++) {
    const t = i / sampleRate;
    const index = 1.6 * Math.exp(-t / 0.35) + 0.35;
    const env = Math.exp(-t / tau);
    let s = Math.sin(w * i + index * Math.sin(w * i)) * 0.8 + Math.sin(w * i) * 0.25;
    if (tine) s += 0.22 * Math.sin(wt * i) * Math.exp(-t / 0.025);
    out[i] = s * env;
  }
}

/** Free–free bar modes (a struck metal bar), the core of a celesta's sound. */
const BAR_MODES = [
  { ratio: 1, amp: 1, decay: 1 },
  { ratio: 2.756, amp: 0.38, decay: 0.32 },
  { ratio: 5.404, amp: 0.16, decay: 0.12 },
  { ratio: 8.933, amp: 0.07, decay: 0.06 },
] as const;

function renderGlass(midi: number, sampleRate: number, out: Float32Array): void {
  const f0 = midiToFrequency(midi);
  const base = 2.2 * Math.pow(523 / f0, 0.3);
  const rand = mulberry32(midi * 104729 + 3);
  for (const m of BAR_MODES) {
    const f = f0 * m.ratio;
    if (f >= sampleRate * 0.45) continue;
    const tau = base * m.decay;
    addPartial(out, sampleRate, f, m.amp, tau, tau * 2.5, 0.2, rand() * 6.28);
    // A second, slightly detuned resonance gives the glassy shimmer.
    addPartial(out, sampleRate, f * 1.0016, m.amp * 0.45, tau, tau * 2.5, 0.2, rand() * 6.28);
  }
}

/** Synthesises one note at full strength. Peak level is about 0.7 (a little lower in the treble). */
export function renderNote(instrument: InstrumentName, midi: number, sampleRate: number): Float32Array<ArrayBuffer> {
  const length = Math.round(noteDuration(instrument, midi) * sampleRate);
  const out = new Float32Array(length);
  if (instrument === 'grand') renderGrand(midi, sampleRate, out);
  else if (instrument === 'electric') renderElectric(midi, sampleRate, out);
  else renderGlass(midi, sampleRate, out);

  // A 1.5 ms fade-in (no click) and a 60 ms fade-out to exact silence.
  const fadeIn = Math.round(sampleRate * 0.0015);
  for (let i = 0; i < fadeIn && i < length; i++) out[i]! *= i / fadeIn;
  const fadeOut = Math.min(length, Math.round(sampleRate * 0.06));
  for (let i = 0; i < fadeOut; i++) out[length - 1 - i]! *= i / fadeOut;

  let peak = 0;
  for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(out[i]!));
  if (peak > 0) {
    const target = 0.7 * (midi > 72 ? Math.pow(0.985, midi - 72) : 1);
    const g = target / peak;
    for (let i = 0; i < length; i++) out[i]! *= g;
  }
  return out;
}

/** Memoises rendered notes per instrument, pitch and sample rate. */
export class NoteBank {
  private readonly cache = new Map<string, Float32Array<ArrayBuffer>>();

  get(instrument: InstrumentName, midi: number, sampleRate: number): Float32Array<ArrayBuffer> {
    const key = `${instrument}:${midi}:${sampleRate}`;
    let s = this.cache.get(key);
    if (!s) {
      s = renderNote(instrument, midi, sampleRate);
      this.cache.set(key, s);
    }
    return s;
  }

  has(instrument: InstrumentName, midi: number, sampleRate: number): boolean {
    return this.cache.has(`${instrument}:${midi}:${sampleRate}`);
  }
}

/** Playback shaping for a key velocity (0..1): loudness and low-pass cutoff. */
export function touch(instrument: InstrumentName, midi: number, velocity: number): { gain: number; cutoff: number } {
  const v = Math.min(1, Math.max(0, velocity));
  const f0 = midiToFrequency(midi);
  const brightness = instrument === 'grand' ? 3 + 38 * v * v : instrument === 'electric' ? 4 + 30 * v : 8 + 30 * v;
  return { gain: 0.12 + 0.88 * Math.pow(v, 1.5), cutoff: Math.min(18000, Math.max(400, f0 * brightness)) };
}

/** How quickly the damper silences a released key, seconds (time constant). */
export function releaseTime(instrument: InstrumentName, midi: number): number {
  if (instrument === 'glass') return 0.3;
  if (instrument === 'electric') return 0.09;
  return midi < 60 ? 0.14 : 0.08;
}
