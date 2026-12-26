import { describe, expect, it } from 'vitest';
import { DEFAULT_TAP_PARAMS, FingerTapDetector, tapParamsFor } from '../src/core/tapDetector';

/** Feeds a bend curve sampled at `fps`, with aim x = time in seconds, and collects events. */
function run(curve: (t: number) => number, seconds: number, fps = 30, det = new FingerTapDetector()) {
  const events: { t: number; kind: 'press' | 'release'; velocity?: number; aimX?: number }[] = [];
  for (let i = 0; i <= seconds * fps; i++) {
    const t = (i / fps) * 1000;
    const u = det.update(t, curve(t / 1000), { x: t / 1000, y: 0.5 });
    if (u.press) events.push({ t, kind: 'press', velocity: u.press.velocity, aimX: u.press.aim.x });
    if (u.release) events.push({ t, kind: 'release' });
  }
  return { events, det };
}

const tap = (at: number, depth: number, down: number, hold: number) => (t: number) => {
  if (t < at) return 15;
  if (t < at + down) return 15 + (depth * (t - at)) / down;
  if (t < at + down + hold) return 15 + depth;
  if (t < at + 2 * down + hold) return 15 + depth * (1 - (t - at - down - hold) / down);
  return 15;
};

describe('FingerTapDetector', () => {
  it('turns a quick bend into one press and one release', () => {
    const { events } = run(tap(0.5, 50, 0.07, 0.3), 1.5);
    expect(events.map((e) => e.kind)).toEqual(['press', 'release']);
    expect(events[0]!.t).toBeGreaterThan(500);
    expect(events[0]!.t).toBeLessThan(620);
  });

  it('aims at where the fingertip was before it moved', () => {
    const { events } = run(tap(0.5, 50, 0.07, 0.3), 1.5);
    // aim.x is the sample time, so it should be just before the tap began.
    expect(events[0]!.aimX).toBeGreaterThan(0.4);
    expect(events[0]!.aimX).toBeLessThanOrEqual(0.5);
  });

  it('never plays a slow curl, however deep', () => {
    const { events } = run((t) => 15 + Math.min(90, t * 20), 6);
    expect(events).toEqual([]);
  });

  it('ignores small twitches below the threshold', () => {
    const { events } = run(tap(0.5, 18, 0.03, 0.1), 1.5);
    expect(events).toEqual([]);
  });

  it('gives a faster tap a higher velocity', () => {
    const slow = run(tap(0.5, 45, 0.16, 0.3), 1.5).events[0]!.velocity!;
    const fast = run(tap(0.5, 45, 0.04, 0.3), 1.5).events[0]!.velocity!;
    expect(fast).toBeGreaterThan(slow);
    expect(fast).toBeLessThanOrEqual(1);
    expect(slow).toBeGreaterThanOrEqual(0.3);
  });

  it('adapts to a relaxed, half-bent resting hand', () => {
    const curve = (t: number) => (t < 2 ? 60 : tap(3, 50, 0.07, 0.3)(t) + 45);
    const { events } = run(curve, 4.5);
    expect(events.map((e) => e.kind)).toEqual(['press', 'release']);
  });

  it('plays fast repeats without a full lift, but not jitter while held', () => {
    // Two taps where the finger only comes halfway back up between them.
    const repeat = (t: number) => {
      if (t < 0.5) return 15;
      if (t < 0.56) return 15 + (t - 0.5) * 900;
      if (t < 0.75) return 69;
      if (t < 0.8) return 69 - (t - 0.75) * 500;
      if (t < 0.85) return 44 + (t - 0.8) * 500;
      if (t < 1.2) return 69;
      return 15;
    };
    expect(run(repeat, 1.6, 60).events.filter((e) => e.kind === 'press')).toHaveLength(2);
    // Held down with ±8° wobble: one note only.
    const wobble = (t: number) => (t < 0.5 ? 15 : t < 0.56 ? 15 + (t - 0.5) * 900 : 69 + 8 * Math.sin(t * 40));
    expect(run(wobble, 2, 30).events.filter((e) => e.kind === 'press')).toHaveLength(1);
  });

  it('reports progress, excess and speed, and resets', () => {
    const det = new FingerTapDetector();
    det.update(0, 15, { x: 0, y: 0 });
    det.update(33, 25, { x: 0, y: 0 });
    expect(det.progress).toBeGreaterThan(0);
    expect(det.progress).toBeLessThan(1);
    expect(det.excess).toBeGreaterThan(0);
    expect(det.speed).toBeGreaterThan(0);
    expect(det.reset()).toBe(false);
    expect(det.excess).toBe(0);
  });

  it('scales thresholds with sensitivity, a little stiffer for ring finger and thumb', () => {
    expect(tapParamsFor(1, 'index').pressDelta).toBeLessThan(tapParamsFor(0, 'index').pressDelta);
    expect(tapParamsFor(0.5, 'ring').pressDelta).toBeGreaterThan(tapParamsFor(0.5, 'index').pressDelta);
    expect(tapParamsFor(0.5, 'thumb').pressDelta).toBeGreaterThan(tapParamsFor(0.5, 'index').pressDelta);
    expect(tapParamsFor(9, 'index')).toEqual(tapParamsFor(1, 'index'));
    expect(DEFAULT_TAP_PARAMS.releaseRatio).toBeLessThan(1);
  });
});
