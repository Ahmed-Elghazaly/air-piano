import { describe, expect, it } from 'vitest';
import {
  inharmonicity,
  NoteBank,
  noteDuration,
  partialFrequency,
  releaseTime,
  renderNote,
  touch,
} from '../src/audio/instruments';
import { impulseResponse } from '../src/audio/reverb';
import { midiToFrequency } from '../src/core/music';

const SR = 16000;

/** Energy at one frequency (Goertzel), normalised by length. */
function power(samples: Float32Array, freq: number, from = 0, len = 4096): number {
  const w = (2 * Math.PI * freq) / SR;
  const k = 2 * Math.cos(w);
  let s1 = 0;
  let s2 = 0;
  for (let i = from; i < from + len && i < samples.length; i++) {
    const s = samples[i]! + k * s1 - s2;
    s2 = s1;
    s1 = s;
  }
  return (s1 * s1 + s2 * s2 - k * s1 * s2) / (len * len);
}

const rms = (s: Float32Array, from: number, len: number) => {
  let e = 0;
  for (let i = from; i < from + len; i++) e += s[i]! * s[i]!;
  return Math.sqrt(e / len);
};

describe('synthesised instruments', () => {
  for (const inst of ['grand', 'electric', 'glass'] as const) {
    it(`${inst}: finite, normalised, decaying, and silent at the end`, () => {
      const s = renderNote(inst, 60, SR);
      expect(s.length).toBe(Math.round(noteDuration(inst, 60) * SR));
      let peak = 0;
      for (const v of s) {
        expect(Number.isFinite(v)).toBe(true);
        peak = Math.max(peak, Math.abs(v));
      }
      expect(peak).toBeCloseTo(0.7, 2);
      expect(rms(s, 0, 2000)).toBeGreaterThan(rms(s, s.length - 4000, 2000) * 2);
      expect(Math.abs(s[s.length - 1]!)).toBe(0);
      expect(Math.abs(s[0]!)).toBe(0);
    });

    it(`${inst}: sounds at its fundamental`, () => {
      const s = renderNote(inst, 69, SR);
      const f0 = power(s, 440, 800);
      expect(f0).toBeGreaterThan(power(s, 440 * 1.5, 800) * 20); // a fifth up: no energy
    });
  }

  it('stretches piano overtones (inharmonicity), more in the treble', () => {
    expect(inharmonicity(96)).toBeGreaterThan(inharmonicity(36));
    const b = inharmonicity(60);
    expect(partialFrequency(261.6, 1, 0)).toBe(261.6);
    expect(partialFrequency(261.6, 10, b)).toBeGreaterThan(2616);
    // The rendered 8th partial sits at the stretched frequency, not 8×f0.
    const s = renderNote('grand', 48, SR);
    const f0 = midiToFrequency(48);
    const stretched = partialFrequency(f0, 6, inharmonicity(48));
    expect(power(s, stretched, 400, 8192)).toBeGreaterThan(power(s, (stretched + 6 * f0) / 2, 400, 8192));
  });

  it('lets bass notes ring longer than treble notes', () => {
    expect(noteDuration('grand', 36)).toBeGreaterThan(noteDuration('grand', 84));
  });

  it('caches renders per instrument, pitch and rate', () => {
    const bank = new NoteBank();
    expect(bank.has('glass', 72, SR)).toBe(false);
    const a = bank.get('glass', 72, SR);
    expect(bank.get('glass', 72, SR)).toBe(a);
    expect(bank.has('glass', 72, SR)).toBe(true);
  });

  it('plays harder notes louder and brighter', () => {
    const soft = touch('grand', 60, 0.2);
    const hard = touch('grand', 60, 1);
    expect(hard.gain).toBeGreaterThan(soft.gain);
    expect(hard.cutoff).toBeGreaterThan(soft.cutoff);
    expect(touch('electric', 60, 5).gain).toBeCloseTo(1);
    expect(touch('glass', 120, 1).cutoff).toBeLessThanOrEqual(18000);
    expect(releaseTime('glass', 60)).toBeGreaterThan(releaseTime('grand', 72));
    expect(releaseTime('electric', 60)).toBeGreaterThan(0);
    expect(releaseTime('grand', 40)).toBeGreaterThan(releaseTime('grand', 80));
  });
});

describe('reverb impulse response', () => {
  it('is stereo, unit energy, silent during pre-delay, and decays', () => {
    const [l, r] = impulseResponse(SR, 2);
    expect(l.length).toBe(2 * SR);
    expect(l[10]).toBe(0);
    let e = 0;
    for (const v of l) e += v * v;
    expect(e).toBeCloseTo(1, 5);
    expect(rms(l, 2000, 2000)).toBeGreaterThan(rms(l, 26000, 2000) * 10);
    expect(l.some((v, i) => v !== r[i])).toBe(true);
  });
});
