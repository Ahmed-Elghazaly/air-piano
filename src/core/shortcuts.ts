import type { KeyboardLayout } from './keyboard';

/**
 * Computer-keyboard play, by physical key (KeyboardEvent.code), so it works
 * the same on QWERTY, AZERTY and others. The home row is the white keys and
 * the row above holds the black keys, the layout most music software uses.
 */
const PIANO_ROW: Readonly<Record<string, number>> = {
  KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9,
  KeyU: 10, KeyJ: 11, KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16, Quote: 17,
}; // prettier-ignore

/** In pad layouts, the home row then the row above it are the pads from left to right. */
const PAD_KEYS: readonly string[] = [
  'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Quote',
  'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP',
]; // prettier-ignore

/** The MIDI note a key plays on this layout, or null if it plays nothing. */
export function noteForCode(code: string, layout: KeyboardLayout): number | null {
  if (layout.kind === 'pads') {
    const i = PAD_KEYS.indexOf(code);
    return i >= 0 && i < layout.keys.length ? layout.keys[i]!.midi : null;
  }
  const offset = PIANO_ROW[code];
  if (offset === undefined) return null;
  const lowest = Math.min(...layout.keys.map((k) => k.midi));
  const midi = lowest + offset;
  return layout.keys.some((k) => k.midi === midi) ? midi : null;
}

export type Command = 'sustain' | 'octaveDown' | 'octaveUp' | 'record' | 'help' | 'diagnostics' | 'close';

/** Non-note shortcuts. R is free because there is no black key between E and F. */
export function commandForCode(code: string, layout: KeyboardLayout): Command | null {
  switch (code) {
    case 'Space':
      return 'sustain';
    case 'ArrowLeft':
    case 'KeyZ':
      return 'octaveDown';
    case 'ArrowRight':
    case 'KeyX':
      return 'octaveUp';
    case 'KeyR':
      return layout.kind === 'piano' ? 'record' : null;
    case 'Slash':
      return 'help';
    case 'Backquote':
      return 'diagnostics';
    case 'Escape':
      return 'close';
    default:
      return null;
  }
}
