import { describe, expect, it } from 'vitest';
import { OneEuroFilter } from '../src/core/oneEuro';
import { gaussian, mulberry32 } from '../src/core/random';

describe('OneEuroFilter', () => {
  const params = { minCutoff: 1.5, beta: 5, dCutoff: 1 };

  it('passes the first sample through and ignores repeated timestamps', () => {
    const f = new OneEuroFilter(params);
    expect(f.filter(3, 0)).toBe(3);
    expect(f.filter(10, 0)).toBe(3);
  });

  it('smooths jitter when still', () => {
    const f = new OneEuroFilter(params);
    const r = mulberry32(1);
    let raw = 0;
    let out = 0;
    for (let i = 0; i < 600; i++) {
      const x = 0.5 + gaussian(r) * 0.01;
      const v = f.filter(x, i * 33);
      if (i > 30) {
        raw += (x - 0.5) ** 2;
        out += (v - 0.5) ** 2;
      }
    }
    expect(Math.sqrt(out)).toBeLessThan(Math.sqrt(raw) * 0.6);
  });

  it('follows a fast move with little lag', () => {
    const f = new OneEuroFilter(params);
    let v = 0;
    for (let i = 0; i <= 10; i++) v = f.filter(i * 0.05, i * 16);
    expect(v).toBeGreaterThan(0.4);
    expect(f.speed).toBeGreaterThan(1);
  });

  it('resets', () => {
    const f = new OneEuroFilter(params);
    f.filter(1, 0);
    f.reset();
    expect(f.filter(7, 100)).toBe(7);
  });
});
