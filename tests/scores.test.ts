import { describe, expect, it } from 'vitest';
import { findKey, pianoLayout } from '../src/core/keyboard';
import { GhostPerformer } from '../src/ghost/performer';
import { parseLine, parseNote, SCORES } from '../src/ghost/scores';
import { stageFor } from './helpers';

describe('scores', () => {
  it('parses note names and lines', () => {
    expect(parseNote('C4')).toBe(60);
    expect(parseNote('F#5')).toBe(78);
    expect(parseNote('A0')).toBe(21);
    expect(() => parseNote('H2')).toThrow();
    const notes = parseLine('C4 r:1 | E4:2', 'R', 120, 1);
    expect(notes).toEqual([
      { time: 0, midi: 60, duration: 0.5, hand: 'R' },
      { time: 1, midi: 64, duration: 1, hand: 'R' },
    ]);
    expect(() => parseLine('C4:0', 'L', 120, 1)).toThrow();
  });

  for (const s of SCORES) {
    it(`${s.title} fits its keyboard and plays one note at a time per hand`, () => {
      const layout = pianoLayout(s.lowMidi, s.whiteCount);
      for (const n of s.notes) expect(findKey(layout, n.midi), `${n.midi}`).toBeDefined();
      for (const hand of ['L', 'R'] as const) {
        const mine = s.notes.filter((n) => n.hand === hand);
        for (let i = 1; i < mine.length; i++) {
          expect(mine[i]!.time).toBeGreaterThanOrEqual(mine[i - 1]!.time + mine[i - 1]!.duration);
        }
      }
      expect(s.length).toBeGreaterThan(Math.max(...s.notes.map((n) => n.time)));
    });
  }

  it('Minuet in G uses a black key (F♯), so the demo shows the sharps zone', () => {
    expect(SCORES.find((s) => s.id === 'minuet')!.notes.some((n) => n.midi % 12 === 6)).toBe(true);
  });

  it('plans a finger for every note and keeps both hands on stage', () => {
    const s = SCORES[0]!;
    const g = new GhostPerformer(s, stageFor(pianoLayout(s.lowMidi, s.whiteCount)));
    expect(g.plannedFingers).toHaveLength(s.notes.length);
    for (let t = 0; t < s.length; t += 0.25) {
      for (const h of g.frameAt(t).hands) {
        expect(h.image[0]!.x).toBeGreaterThan(0);
        expect(h.image[0]!.x).toBeLessThan(1);
      }
    }
  });
});
