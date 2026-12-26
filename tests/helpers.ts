import { airBounds, findKey, keyInAir, pianoLayout, type KeyboardLayout } from '../src/core/keyboard';
import type { StageInfo } from '../src/ghost/performer';

/** A 16:9 stage with the keyboard across 96% of the width and the sharps zone above 33%. */
export const STAGE = { left: 0.02, width: 0.96, splitY: 0.33, aspect: 16 / 9 };

export function stageFor(layout: KeyboardLayout, aspect = STAGE.aspect): StageInfo {
  return {
    aspect,
    splitY: STAGE.splitY,
    keyWidth: STAGE.width / layout.whiteCount,
    target: (midi) => {
      const key = findKey(layout, midi);
      if (!key) return null;
      const b = airBounds(layout, key);
      return {
        x: STAGE.left + ((b.x0 + b.x1) / 2) * STAGE.width,
        halfWidth: ((b.x1 - b.x0) / 2) * STAGE.width,
        sharpZone: key.black,
      };
    },
  };
}

/** The key a press at stage (x, y) lands on. */
export function keyAt(layout: KeyboardLayout, x: number, y: number): number | null {
  return keyInAir(layout, (x - STAGE.left) / STAGE.width, y < STAGE.splitY)?.midi ?? null;
}

export const defaultLayout = (): KeyboardLayout => pianoLayout(48, 15);
