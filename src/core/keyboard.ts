import { isBlackKey, noteName } from './music';

export type LayoutKind = 'piano' | 'pads';

export interface Key {
  readonly midi: number;
  readonly label: string;
  readonly black: boolean;
  /** Left and right edges as fractions (0..1) of the keyboard's width. */
  readonly x0: number;
  readonly x1: number;
}

export interface KeyboardLayout {
  readonly kind: LayoutKind;
  /** White keys first (left to right), then black keys, so drawing in order layers correctly. */
  readonly keys: readonly Key[];
  readonly whiteCount: number;
}

/** Black keys are this fraction of a white key's length… */
export const BLACK_KEY_LENGTH = 0.62;
/** …and this fraction of its width. */
export const BLACK_KEY_WIDTH = 0.6;
/**
 * In the air a black key is easier to hit than it looks, because nothing
 * sits beside it: its target is this fraction of a white key's width.
 */
export const BLACK_AIR_WIDTH = 0.9;

/** A real piano section: `whiteCount` white keys from `lowMidi` (moved down to a white key if needed). */
export function pianoLayout(lowMidi: number, whiteCount: number): KeyboardLayout {
  let m = Math.round(lowMidi);
  while (isBlackKey(m)) m--;
  const whites: number[] = [];
  for (; whites.length < whiteCount; m++) if (!isBlackKey(m)) whites.push(m);
  const w = 1 / whiteCount;
  const keys: Key[] = whites.map((midi, i) => ({
    midi,
    label: noteName(midi),
    black: false,
    x0: i * w,
    x1: (i + 1) * w,
  }));
  whites.forEach((midi, i) => {
    if (i === whites.length - 1 || !isBlackKey(midi + 1)) return;
    const centre = (i + 1) * w;
    const half = (BLACK_KEY_WIDTH * w) / 2;
    keys.push({ midi: midi + 1, label: noteName(midi + 1), black: true, x0: centre - half, x1: centre + half });
  });
  return { kind: 'piano', keys, whiteCount };
}

/** Equal-width pads, one per note (used for scales, where every pad is "in key"). */
export function padLayout(midis: readonly number[]): KeyboardLayout {
  const w = 1 / midis.length;
  return {
    kind: 'pads',
    keys: midis.map((midi, i) => ({ midi, label: noteName(midi), black: false, x0: i * w, x1: (i + 1) * w })),
    whiteCount: midis.length,
  };
}

const whiteAt = (layout: KeyboardLayout, u: number): Key | null => {
  if (u < 0 || u >= 1) return null;
  for (const k of layout.keys) if (!k.black && u >= k.x0 && u < k.x1) return k;
  return null;
};

/**
 * Which key a pointer or touch at (u, v) is on. u runs across the keyboard,
 * v down it (0 = the back edge), both 0..1. Black keys sit on top.
 */
export function keyAtPointer(layout: KeyboardLayout, u: number, v: number): Key | null {
  if (v < 0 || v > 1) return null;
  if (v < BLACK_KEY_LENGTH) {
    for (const k of layout.keys) if (k.black && u >= k.x0 && u < k.x1) return k;
  }
  return whiteAt(layout, u);
}

/** The air target of a black key: centred on the key, {@link BLACK_AIR_WIDTH} of a white key wide. */
export function airBounds(layout: KeyboardLayout, key: Key): { x0: number; x1: number } {
  if (!key.black) return { x0: key.x0, x1: key.x1 };
  const c = (key.x0 + key.x1) / 2;
  const half = BLACK_AIR_WIDTH / layout.whiteCount / 2;
  return { x0: c - half, x1: c + half };
}

/**
 * Which key a fingertip in the air is aiming at. A camera only sees left and
 * right reliably, so on the piano layout height picks the row: a fingertip in
 * the upper zone (`inSharpZone`) plays the black key it is over, if any;
 * anywhere else it plays the white key below it.
 */
export function keyInAir(layout: KeyboardLayout, u: number, inSharpZone: boolean): Key | null {
  if (layout.kind === 'piano' && inSharpZone) {
    for (const k of layout.keys) {
      if (!k.black) continue;
      const b = airBounds(layout, k);
      if (u >= b.x0 && u < b.x1) return k;
    }
  }
  return whiteAt(layout, u);
}

export const findKey = (layout: KeyboardLayout, midi: number): Key | undefined =>
  layout.keys.find((k) => k.midi === midi);

/** How many white keys suit a stage this many CSS pixels wide: about 70–110 px a key. */
export function autoWhiteCount(widthPx: number): number {
  if (widthPx < 520) return 8;
  if (widthPx < 900) return 11;
  return 15;
}
