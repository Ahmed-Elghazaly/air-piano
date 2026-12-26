import { describe, expect, it } from 'vitest';
import type { HandObservation, TrackingFrame } from '../src/core/hand';
import { GestureEngine } from '../src/core/gestureEngine';
import { pianoLayout } from '../src/core/keyboard';
import { gaussian, mulberry32 } from '../src/core/random';
import { vec3 } from '../src/core/vec';
import { GhostPerformer } from '../src/ghost/performer';
import { SCORES, type Score } from '../src/ghost/scores';
import { keyAt, stageFor } from './helpers';

interface Played {
  midi: number;
  time: number;
  hand: 'L' | 'R';
}

/** Runs a score through ghost hands → gesture engine → keyboard, like the app does. */
function perform(scoreIndex: number, opts: { fps?: number; noise?: number; aspect?: number; seed?: number } = {}) {
  const score = SCORES[scoreIndex]!;
  const layout = pianoLayout(score.lowMidi, score.whiteCount);
  const stage = stageFor(layout, opts.aspect);
  const ghost = new GhostPerformer(score, stage);
  const engine = new GestureEngine((p) => ({ x: p.x, y: p.y }));
  const rand = mulberry32(opts.seed ?? 7);
  const noisy = (h: HandObservation): HandObservation => {
    const n = opts.noise ?? 0;
    if (n === 0) return h;
    return {
      ...h,
      image: h.image.map((p) => vec3(p.x + gaussian(rand) * n * 0.05, p.y + gaussian(rand) * n * 0.05, p.z)),
      world: h.world.map((p) => vec3(p.x + gaussian(rand) * n, p.y + gaussian(rand) * n, p.z + gaussian(rand) * n)),
    };
  };
  const played: Played[] = [];
  const dt = 1 / (opts.fps ?? 30);
  for (let t = 0; t < score.length; t += dt) {
    const raw = ghost.frameAt(t);
    const frame: TrackingFrame = { time: raw.time, hands: raw.hands.map(noisy) };
    for (const e of engine.update(frame).events) {
      if (e.kind !== 'press') continue;
      const midi = keyAt(layout, e.x, e.y);
      // The ghost lists its hands left then right, so they get ids 1 and 2.
      if (midi !== null) played.push({ midi, time: e.time / 1000, hand: e.handId === 1 ? 'L' : 'R' });
    }
  }
  return { score, played, frame: dt };
}

/** Checks each hand separately: the right notes, in order, each within a small slack plus one camera frame of the score. */
function expectFaithful(score: Score, played: readonly Played[], frame: number, slack = 0.045): void {
  for (const hand of ['L', 'R'] as const) {
    const want = score.notes.filter((n) => n.hand === hand);
    const got = played.filter((p) => p.hand === hand);
    expect(got.map((p) => p.midi)).toEqual(want.map((n) => n.midi));
    got.forEach((p, k) => {
      expect(Math.abs(p.time - want[k]!.time)).toBeLessThan(slack + frame);
    });
  }
}

describe('ghost hands through the real gesture pipeline', () => {
  for (const [i, s] of SCORES.entries()) {
    it(`plays every note of ${s.title}, in order, on time`, () => {
      const { score, played, frame } = perform(i);
      expectFaithful(score, played, frame, 0.1);
    });
  }

  it('survives tracking noise (1 mm joint jitter) at 24 fps', () => {
    for (const seed of [1, 2, 3]) {
      const { score, played, frame } = perform(0, { fps: 24, noise: 0.001, seed });
      expectFaithful(score, played, frame, 0.1);
    }
  });

  it('works on a portrait phone stage', () => {
    const { score, played, frame } = perform(1, { aspect: 9 / 19.5 });
    expectFaithful(score, played, frame);
  });
});
