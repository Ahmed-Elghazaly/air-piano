import { describe, expect, it } from 'vitest';
import { add, angleBetween, clamp, distance, lerp, rotateY, rotateZ, smoothstep, sub, vec3 } from '../src/core/vec';

describe('vec', () => {
  it('adds, subtracts and measures', () => {
    expect(add(vec3(1, 2, 3), vec3(1, 1, 1))).toEqual(vec3(2, 3, 4));
    expect(sub(vec3(1, 2, 3), vec3(1, 1, 1))).toEqual(vec3(0, 1, 2));
    expect(distance(vec3(0, 0, 0), vec3(3, 4, 0))).toBe(5);
    expect(lerp(vec3(0, 0, 0), vec3(10, 0, 0), 0.25).x).toBe(2.5);
  });

  it('measures angles in degrees and survives zero vectors', () => {
    expect(angleBetween(vec3(1, 0, 0), vec3(0, 1, 0))).toBeCloseTo(90);
    expect(angleBetween(vec3(1, 0, 0), vec3(-1, 0, 0))).toBeCloseTo(180);
    expect(angleBetween(vec3(1, 0, 0), vec3(2, 0, 0))).toBeCloseTo(0);
    expect(angleBetween(vec3(0, 0, 0), vec3(1, 0, 0))).toBe(0);
  });

  it('rotates', () => {
    const r = rotateZ(vec3(1, 0, 0), Math.PI / 2);
    expect(r.x).toBeCloseTo(0);
    expect(r.y).toBeCloseTo(1);
    const q = rotateY(vec3(1, 0, 0), Math.PI / 2);
    expect(q.z).toBeCloseTo(-1);
  });

  it('clamps and smoothsteps', () => {
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-5, 0, 1)).toBe(0);
    expect(smoothstep(0, 1, 0.5)).toBe(0.5);
    expect(smoothstep(0, 1, -1)).toBe(0);
    expect(smoothstep(0, 1, 2)).toBe(1);
    expect(smoothstep(1, 1, 0)).toBe(0);
    expect(smoothstep(1, 1, 2)).toBe(1);
  });
});
