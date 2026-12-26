import { describe, expect, it } from 'vitest';
import { GestureEngine, type GestureEvent } from '../src/core/gestureEngine';
import type { FingerName, TrackingFrame } from '../src/core/hand';
import { HandAssociator } from '../src/core/handAssociator';
import { buildHand } from '../src/ghost/handModel';

const identity = (p: { x: number; y: number }) => ({ x: p.x, y: p.y });

/** One right hand at x with the given extra bends. */
const frame = (t: number, flex: Partial<Record<FingerName, number>> = {}, x = 0.5): TrackingFrame => ({
  time: t,
  hands: [buildHand({ side: 'Right', x, y: 0.7, scale: 2, aspect: 1.6, flex })],
});

/** Runs a bend timeline (seconds → flex) for 2 s at 30 fps. */
function run(engine: GestureEngine, flexAt: (t: number) => Partial<Record<FingerName, number>>, seconds = 2) {
  const events: GestureEvent[] = [];
  for (let i = 0; i <= seconds * 30; i++) {
    const t = i / 30;
    events.push(...engine.update(frame(t * 1000, flexAt(t))).events);
  }
  return events;
}

const tapCurve = (t: number, at: number, depth = 55) =>
  t < at
    ? 0
    : t < at + 0.07
      ? (depth * (t - at)) / 0.07
      : t < at + 0.4
        ? depth
        : t < at + 0.5
          ? depth * (1 - (t - at - 0.4) / 0.1)
          : 0;

describe('GestureEngine', () => {
  it('plays a tapped finger and releases it', () => {
    const events = run(new GestureEngine(identity), (t) => ({ index: tapCurve(t, 0.6) }));
    expect(events.map((e) => `${e.kind}:${e.finger}`)).toEqual(['press:index', 'release:index']);
    const press = events[0]!;
    expect(press.kind === 'press' && press.velocity).toBeGreaterThan(0.3);
  });

  it('plays chords: several fingers at once', () => {
    const events = run(new GestureEngine(identity), (t) => ({
      index: tapCurve(t, 0.6),
      ring: tapCurve(t, 0.6),
      pinky: tapCurve(t, 0.6),
    }));
    expect(
      events
        .filter((e) => e.kind === 'press')
        .map((e) => e.finger)
        .sort(),
    ).toEqual(['index', 'pinky', 'ring']);
  });

  it('ignores a neighbour that is only dragged along', () => {
    const events = run(new GestureEngine(identity), (t) => ({
      middle: tapCurve(t, 0.6, 70),
      ring: tapCurve(t, 0.6, 38),
    }));
    expect(events.filter((e) => e.kind === 'press').map((e) => e.finger)).toEqual(['middle']);
    // Its release is silent too.
    expect(events.filter((e) => e.kind === 'release').map((e) => e.finger)).toEqual(['middle']);
  });

  it('can be told not to suppress coupled fingers', () => {
    const events = run(new GestureEngine(identity, { suppressCoupled: false }), (t) => ({
      middle: tapCurve(t, 0.6, 70),
      ring: tapCurve(t, 0.6, 38),
    }));
    expect(events.filter((e) => e.kind === 'press')).toHaveLength(2);
  });

  it('only plays thumbs when asked', () => {
    const off = run(new GestureEngine(identity), (t) => ({ thumb: tapCurve(t, 0.6, 70) }));
    expect(off).toEqual([]);
    const engine = new GestureEngine(identity);
    engine.setOptions({ useThumbs: true });
    expect(engine.currentOptions.useThumbs).toBe(true);
    const on = run(engine, (t) => ({ thumb: tapCurve(t, 0.6, 70) }));
    expect(on.map((e) => e.kind)).toEqual(['press', 'release']);
  });

  it('releases held notes when the hand leaves the frame (after a short grace)', () => {
    const engine = new GestureEngine(identity);
    let events: GestureEvent[] = [];
    for (let i = 0; i <= 30; i++)
      events.push(...engine.update(frame((i / 30) * 1000, { index: tapCurve(i / 30, 0.6) })).events);
    expect(events.some((e) => e.kind === 'press')).toBe(true);
    events = engine.update({ time: 1050, hands: [] }).events;
    expect(events).toEqual([]);
    events = engine.update({ time: 1300, hands: [] }).events;
    expect(events.map((e) => e.kind)).toEqual(['release']);
  });

  it('releaseAll lets go of everything', () => {
    const engine = new GestureEngine(identity);
    for (let i = 0; i <= 30; i++) engine.update(frame((i / 30) * 1000, { index: tapCurve(i / 30, 0.6) }));
    expect(engine.releaseAll(2000).map((e) => e.kind)).toEqual(['release']);
  });

  it('maps landmarks through the stage mapper and reports cursors', () => {
    const engine = new GestureEngine((p) => ({ x: p.x * 2, y: p.y }));
    const r = engine.update(frame(0, {}, 0.25));
    expect(r.hands).toHaveLength(1);
    expect(r.cursors).toHaveLength(5);
    expect(r.cursors.find((c) => c.finger === 'thumb')!.active).toBe(false);
    expect(r.hands[0]!.points[0]!.x).toBeCloseTo(0.5, 5);
    engine.setMapper(identity);
    expect(engine.update(frame(33, {}, 0.25)).hands[0]!.points[0]!.x).toBeCloseTo(0.25, 5);
  });
});

describe('HandAssociator', () => {
  it('keeps ids stable however MediaPipe orders the hands', () => {
    const a = new HandAssociator();
    const [l, r] = a.assign(
      [
        { x: 0.2, y: 0.5 },
        { x: 0.8, y: 0.5 },
      ],
      0,
    );
    expect(
      a.assign(
        [
          { x: 0.82, y: 0.5 },
          { x: 0.21, y: 0.5 },
        ],
        33,
      ),
    ).toEqual([r, l]);
  });

  it('gives a new id to a hand that jumped or came back too late', () => {
    const a = new HandAssociator(0.3, 400);
    const [id] = a.assign([{ x: 0.2, y: 0.5 }], 0);
    expect(a.assign([{ x: 0.9, y: 0.5 }], 33)[0]).not.toBe(id);
    const [id2] = a.assign([{ x: 0.5, y: 0.5 }], 1000);
    expect(a.assign([{ x: 0.5, y: 0.5 }], 2000)[0]).not.toBe(id2);
    a.reset();
    expect(a.assign([{ x: 0.5, y: 0.5 }], 2010)).toHaveLength(1);
  });
});
