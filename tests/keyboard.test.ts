import { describe, expect, it } from 'vitest';
import {
  airBounds,
  autoWhiteCount,
  BLACK_KEY_LENGTH,
  findKey,
  keyAtPointer,
  keyInAir,
  padLayout,
  pianoLayout,
} from '../src/core/keyboard';
import {
  isBlackKey,
  isScaleName,
  midiToFrequency,
  noteName,
  octaveOf,
  pitchClass,
  pitchClassName,
  pitchHue,
  scaleNotes,
  SCALES,
} from '../src/core/music';

describe('music', () => {
  it('names notes and converts to frequency', () => {
    expect(noteName(60)).toBe('C4');
    expect(noteName(61)).toBe('C♯4');
    expect(noteName(61, true)).toBe('C#4');
    expect(noteName(21)).toBe('A0');
    expect(midiToFrequency(69)).toBe(440);
    expect(midiToFrequency(81)).toBeCloseTo(880);
    expect(pitchClass(-1)).toBe(11);
    expect(octaveOf(59)).toBe(3);
    expect(pitchClassName(13)).toBe('C♯');
  });

  it('knows black keys and colours by the circle of fifths', () => {
    expect([60, 61, 62, 63, 64, 65, 66].map(isBlackKey)).toEqual([false, true, false, true, false, false, true]);
    expect(pitchHue(60)).toBe(0);
    expect(pitchHue(67)).toBe(30); // G is a fifth above C: the next colour
  });

  it('builds scales from a root', () => {
    expect(scaleNotes(0, 'major', 60, 8)).toEqual([60, 62, 64, 65, 67, 69, 71, 72]);
    expect(scaleNotes(9, 'minorPentatonic', 57, 6)).toEqual([57, 60, 62, 64, 67, 69]);
    expect(scaleNotes(2, 'pentatonic', 60, 3)).toEqual([62, 64, 66]); // D E F♯
    expect(isScaleName('blues')).toBe(true);
    expect(isScaleName('nope')).toBe(false);
    expect(Object.keys(SCALES)).toContain('minor');
  });
});

describe('keyboard layouts', () => {
  it('lays out a piano with black keys between the right whites', () => {
    const l = pianoLayout(48, 15);
    const whites = l.keys.filter((k) => !k.black);
    const blacks = l.keys.filter((k) => k.black);
    expect(whites).toHaveLength(15);
    expect(whites[0]!.midi).toBe(48);
    expect(whites.at(-1)!.midi).toBe(72);
    expect(blacks.map((k) => k.midi)).toEqual([49, 51, 54, 56, 58, 61, 63, 66, 68, 70]);
    expect(whites[0]!.x0).toBe(0);
    expect(whites.at(-1)!.x1).toBeCloseTo(1);
  });

  it('starts on a white key even if asked for a black one', () => {
    expect(pianoLayout(49, 3).keys[0]!.midi).toBe(48);
  });

  it('makes equal pads', () => {
    const l = padLayout([60, 62, 64, 67]);
    expect(l.kind).toBe('pads');
    expect(l.keys.map((k) => k.x1 - k.x0)).toEqual([0.25, 0.25, 0.25, 0.25]);
  });

  it('hit-tests a pointer with black keys on top', () => {
    const l = pianoLayout(60, 7);
    const w = 1 / 7;
    expect(keyAtPointer(l, w * 1.0, 0.3)?.midi).toBe(61); // on the C♯ near the front
    expect(keyAtPointer(l, w * 1.0, BLACK_KEY_LENGTH + 0.1)?.midi).toBe(62); // below it: D
    expect(keyAtPointer(l, w * 0.5, 0.3)?.midi).toBe(60);
    expect(keyAtPointer(l, 0.5, -0.1)).toBeNull();
    expect(keyAtPointer(l, 1.2, 0.5)).toBeNull();
  });

  it('picks black keys in the air only from the sharps zone', () => {
    const l = pianoLayout(60, 7);
    const w = 1 / 7;
    expect(keyInAir(l, w * 1.02, true)?.midi).toBe(61);
    expect(keyInAir(l, w * 1.02, false)?.midi).toBe(62);
    // No black key between E and F: the sharps zone falls back to the white key below.
    expect(keyInAir(l, w * 3.0, true)?.midi).toBe(65);
    expect(keyInAir(l, -0.01, false)).toBeNull();
    const pads = padLayout([60, 62, 64]);
    expect(keyInAir(pads, 0.5, true)?.midi).toBe(62);
  });

  it('makes black keys wider targets in the air than they look', () => {
    const l = pianoLayout(60, 7);
    const cs = findKey(l, 61)!;
    const air = airBounds(l, cs);
    expect(air.x1 - air.x0).toBeGreaterThan(cs.x1 - cs.x0);
    expect(airBounds(l, findKey(l, 60)!)).toEqual({ x0: 0, x1: 1 / 7 });
  });

  it('fits more keys on wider screens', () => {
    expect(autoWhiteCount(390)).toBe(8);
    expect(autoWhiteCount(768)).toBe(11);
    expect(autoWhiteCount(1440)).toBe(15);
  });
});
