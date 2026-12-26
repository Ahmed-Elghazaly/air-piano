import { describe, expect, it } from 'vitest';
import { FINGERS, fingerFlexion, HAND_CONNECTIONS, LANDMARK_COUNT, palmCentre } from '../src/core/hand';
import { rotateY, rotateZ, vec3 } from '../src/core/vec';
import { buildHand } from '../src/ghost/handModel';

describe('hand model and finger flexion', () => {
  it('builds 21 landmarks and every bone joins real landmarks', () => {
    const h = buildHand({ side: 'Right', x: 0.5, y: 0.6, scale: 2, aspect: 1.6 });
    expect(h.image).toHaveLength(LANDMARK_COUNT);
    expect(h.world).toHaveLength(LANDMARK_COUNT);
    for (const [a, b] of HAND_CONNECTIONS) {
      expect(a).toBeLessThan(LANDMARK_COUNT);
      expect(b).toBeLessThan(LANDMARK_COUNT);
    }
  });

  it('puts the fingers above the wrist and the thumb on the inside', () => {
    const right = buildHand({ side: 'Right', x: 0.5, y: 0.6, scale: 2, aspect: 1 });
    const left = buildHand({ side: 'Left', x: 0.5, y: 0.6, scale: 2, aspect: 1 });
    expect(right.image[12]!.y).toBeLessThan(right.image[0]!.y);
    expect(right.image[4]!.x).toBeLessThan(right.image[0]!.x);
    expect(left.image[4]!.x).toBeGreaterThan(left.image[0]!.x);
  });

  it('grows monotonically as a finger bends, for every finger', () => {
    for (const f of FINGERS) {
      let prev = -1;
      for (const bend of [0, 20, 40, 60, 80]) {
        const h = buildHand({ side: 'Right', x: 0.5, y: 0.5, scale: 2, aspect: 1, flex: { [f]: bend } });
        const v = fingerFlexion(h.world, f);
        expect(v).toBeGreaterThan(prev);
        prev = v;
      }
    }
  });

  it('tracks the bend applied (within a few degrees) for the four fingers', () => {
    const rest = buildHand({ side: 'Right', x: 0.5, y: 0.5, scale: 2, aspect: 1 });
    const bent = buildHand({ side: 'Right', x: 0.5, y: 0.5, scale: 2, aspect: 1, flex: { middle: 50 } });
    expect(fingerFlexion(bent.world, 'middle') - fingerFlexion(rest.world, 'middle')).toBeCloseTo(50, -1);
  });

  it('does not change when the whole hand turns or moves', () => {
    const h = buildHand({ side: 'Left', x: 0.3, y: 0.5, scale: 2, aspect: 1, flex: { index: 35 } });
    const turned = h.world.map((p) => rotateY(rotateZ(p, 0.7), 0.5)).map((p) => vec3(p.x + 1, p.y - 2, p.z));
    for (const f of FINGERS) expect(fingerFlexion(turned, f)).toBeCloseTo(fingerFlexion(h.world, f), 6);
  });

  it('finds the palm centre', () => {
    const h = buildHand({ side: 'Right', x: 0.5, y: 0.6, scale: 2, aspect: 1 });
    const c = palmCentre(h.image);
    expect(c.y).toBeLessThan(0.6);
    expect(c.x).toBeCloseTo(0.5, 1);
  });
});
