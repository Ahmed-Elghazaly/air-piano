import { describe, expect, it } from 'vitest';
import { findKey, pianoLayout } from '../src/core/keyboard';
import { Effects, ribbonSpan, RISE_SPEED } from '../src/render/effects';
import { airRect, keyRect, stageGeometry, toKeyboardU } from '../src/render/layoutGeometry';
import { glow, hsla, keyLit } from '../src/render/palette';

describe('stage geometry', () => {
  it('puts a 90–190 px keyboard along the bottom, above the safe area', () => {
    const g = stageGeometry(1440, 900, 0);
    expect((g.bottom - g.top) * 900).toBeCloseTo(180);
    expect(g.splitY).toBeLessThan(g.top);
    expect(g.left + g.width).toBeCloseTo(1 - g.left);
    const phone = stageGeometry(390, 844, 34);
    expect(phone.bottom * 844).toBeCloseTo(844 - 42);
    expect((stageGeometry(800, 300).bottom - stageGeometry(800, 300).top) * 300).toBeCloseTo(90);
  });

  it('converts between key and stage coordinates', () => {
    const g = stageGeometry(1000, 800);
    const l = pianoLayout(60, 7);
    const c = findKey(l, 60)!;
    const r = keyRect(g, c);
    expect(toKeyboardU(g, r.x0)).toBeCloseTo(0);
    const cs = findKey(l, 61)!;
    expect(airRect(g, l, cs).x1 - airRect(g, l, cs).x0).toBeGreaterThan(keyRect(g, cs).x1 - keyRect(g, cs).x0);
  });
});

describe('effects', () => {
  it('grows a ribbon while held and floats it away after release', () => {
    const fx = new Effects();
    fx.strike('a', 60, 0, 1, 0.1, 0.2, 0.8, 0);
    expect(fx.sparks.length).toBeGreaterThan(10);
    const held = ribbonSpan(fx.ribbons[0]!, 1000, 0.8);
    expect(held.bottom).toBe(0.8);
    expect(held.top).toBeCloseTo(0.8 - RISE_SPEED);
    fx.release('a', 1000);
    const later = ribbonSpan(fx.ribbons[0]!, 2000, 0.8);
    expect(later.bottom).toBeCloseTo(0.8 - RISE_SPEED);
    fx.update(1000, 0.8);
    fx.update(1500, 0.8);
    expect(fx.sparks.every((s) => s.life > 0)).toBe(true);
    for (let t = 1600; t <= 9000; t += 50) fx.update(t, 0.8);
    expect(fx.ribbons).toHaveLength(0);
    expect(fx.sparks).toHaveLength(0);
  });

  it('restriking an owner closes its previous ribbon; reduced motion has no sparks', () => {
    const fx = new Effects(true);
    fx.strike('a', 60, 0, 0.5, 0, 0.1, 0.8, 0);
    fx.strike('a', 62, 0, 0.5, 0.1, 0.2, 0.8, 100);
    expect(fx.ribbons[0]!.end).toBe(100);
    expect(fx.sparks).toHaveLength(0);
    fx.releaseAll(200);
    expect(fx.ribbons.every((r) => r.end !== null)).toBe(true);
  });
});

describe('palette', () => {
  it('formats colours and wraps hues', () => {
    expect(hsla(-30, 50, 50, 0.5)).toBe('hsla(330, 50%, 50%, 0.5)');
    expect(keyLit(390)).toContain('hsla(30,');
    expect(glow(10, 0.2)).toContain('0.2)');
  });
});
