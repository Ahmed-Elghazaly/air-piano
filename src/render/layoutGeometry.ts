import { airBounds, type Key, type KeyboardLayout } from '../core/keyboard';

/** Where the keyboard and the air zones sit on the stage, in 0..1 stage units. */
export interface StageGeometry {
  readonly left: number;
  readonly width: number;
  /** Keyboard top and bottom edges. */
  readonly top: number;
  readonly bottom: number;
  /** Fingertips above this line aim at black keys (piano layout only). */
  readonly splitY: number;
  /** Stage width ÷ height. */
  readonly aspect: number;
}

/**
 * Sizes the keyboard for a stage of `w`×`h` CSS pixels: a strip along the
 * bottom about a fifth of the height (90–190 px), clear of the phone's home
 * indicator (`bottomInset`).
 */
export function stageGeometry(w: number, h: number, bottomInset = 0): StageGeometry {
  const kbH = Math.min(190, Math.max(90, h * 0.2));
  const bottomPx = h - Math.max(14, bottomInset + 8);
  const sidePx = Math.max(10, w * 0.02);
  const top = (bottomPx - kbH) / h;
  return {
    left: sidePx / w,
    width: (w - 2 * sidePx) / w,
    top,
    bottom: bottomPx / h,
    splitY: top * 0.42,
    aspect: w / h,
  };
}

/** A key's edges in stage units, for drawing. */
export function keyRect(g: StageGeometry, key: Key): { x0: number; x1: number } {
  return { x0: g.left + key.x0 * g.width, x1: g.left + key.x1 * g.width };
}

/** A key's air target in stage units (black keys are wider in the air than on the keyboard). */
export function airRect(g: StageGeometry, layout: KeyboardLayout, key: Key): { x0: number; x1: number } {
  const b = airBounds(layout, key);
  return { x0: g.left + b.x0 * g.width, x1: g.left + b.x1 * g.width };
}

/** Stage x → 0..1 across the keyboard. */
export const toKeyboardU = (g: StageGeometry, x: number): number => (x - g.left) / g.width;
